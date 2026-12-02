import { JUNK_LINE_IDS, LINE_ORDER, LINES, RUNES, RUNE_BY_ID } from './config';
import { classifyPose, displaySplit, estimateProbability, load, usefulSharePositive } from './model';
import type {
  CoachAdvice,
  LineId,
  ObjectState,
  RecalCounters,
  RuneConfig,
  RuneRecommendation,
  TargetOverrides,
} from './types';

export function effectiveTarget(lineId: LineId, overrides?: TargetOverrides): number | null {
  if (overrides && lineId in overrides) return overrides[lineId] ?? null;
  return LINES[lineId].defaultTarget;
}

function meetsTarget(state: ObjectState, lineId: LineId, overrides?: TargetOverrides): boolean {
  const target = effectiveTarget(lineId, overrides);
  return target === null || state.values[lineId] >= target;
}

function toRecommendation(
  rune: RuneConfig,
  state: ObjectState,
  counters: RecalCounters,
  exoPassRate?: number
): RuneRecommendation | null {
  const estimate = estimateProbability(rune, state, counters, exoPassRate);
  if (!estimate) return null;
  const split = displaySplit(estimate, state.puits, rune.weight);
  return { rune, estimate, ...split };
}

/** Classe des candidats du meilleur au moins bon par un score donné, renvoie le
 *  meilleur + les 3 suivants en alternatives (règle "3 suivantes en alternatives"). */
function pickBestWithAlternatives<T>(
  candidates: T[],
  score: (c: T) => number
): { best: T | null; alternatives: T[] } {
  const ranked = [...candidates].sort((a, b) => score(b) - score(a));
  return { best: ranked[0] ?? null, alternatives: ranked.slice(1, 4) };
}

/** Seuil de poids (règle étape 1) en dessous duquel une rune sur une ligne "réserve"
 *  est candidate pour monter le puits. Modifiable. */
export const JUNK_RUNE_WEIGHT_CEILING = 15;

/** Cible de puits avant de tenter l'exo — le poids de la rune d'exo elle-même
 *  (90 pour Ga Pme), pour que l'échec soit intégralement absorbé. */
function exoTargetPuits(): number {
  return RUNE_BY_ID.gaPme.weight;
}

function stepUrgence(state: ObjectState, counters: RecalCounters, exoPassRate?: number): CoachAdvice | null {
  if (state.values.po >= LINES.po.max) return null;
  const rune = RUNE_BY_ID.po;
  const recommendation = toRecommendation(rune, state, counters, exoPassRate);
  return {
    step: 'urgence',
    puits: state.puits,
    recommendation,
    alternatives: [],
    reason: 'La Portée est tombée à 0 : elle est critique et ne se retrouve jamais autrement — on la répare avant tout le reste.',
    averageAttempts: null,
    warning: 'Portée perdue — priorité absolue tant qu\'elle n\'est pas récupérée.',
  };
}

function stepPuits(state: ObjectState, counters: RecalCounters, exoPassRate?: number): CoachAdvice {
  const candidates = RUNES.filter(
    (r) => JUNK_LINE_IDS.includes(r.lineId) && r.weight <= JUNK_RUNE_WEIGHT_CEILING && classifyPose(r, state.values[r.lineId]) !== null
  );

  const partUtile = usefulSharePositive(state.values);
  const score = (rune: RuneConfig): number => {
    const estimate = estimateProbability(rune, state, counters, exoPassRate);
    if (!estimate) return -Infinity;
    const w = rune.weight;
    const passe = estimate.critique + estimate.neutre;
    return estimate.echec * 1.3 * w * (1 - 0.5 * partUtile) - passe * Math.min(w, state.puits);
  };

  const { best, alternatives } = pickBestWithAlternatives(candidates, score);
  const recommendation = best ? toRecommendation(best, state, counters, exoPassRate) : null;
  const altRecs = alternatives.map((r) => toRecommendation(r, state, counters, exoPassRate)).filter((r): r is RuneRecommendation => !!r);

  return {
    step: 'puits',
    puits: state.puits,
    recommendation,
    alternatives: altRecs,
    reason: `Puits à ${state.puits.toFixed(1)}/${exoTargetPuits()} : on pose des runes sur les lignes réserve (Chance, Sagesse, Dommages Eau) pour le monter avant de risquer le PM — sans toucher aux lignes utiles.`,
    averageAttempts: null,
    warning: recommendation === null ? "Aucune rune réserve éligible (toutes au-delà du plafond over) : vérifie le calibrage de l'objectif." : null,
  };
}

function stepExo(state: ObjectState, counters: RecalCounters, exoPassRate?: number): CoachAdvice {
  const rune = RUNE_BY_ID.gaPme;
  const recommendation = toRecommendation(rune, state, counters, exoPassRate);
  const passe = recommendation ? recommendation.estimate.critique + recommendation.estimate.neutre : 0;
  return {
    step: 'exo',
    puits: state.puits,
    recommendation,
    alternatives: [],
    reason: `Puits ≥ ${exoTargetPuits()} : un échec serait entièrement absorbé sans toucher aux lignes. C'est le bon moment pour tenter Ga Pme.`,
    averageAttempts: passe > 0 ? 1 / passe : null,
    warning: null,
  };
}

const CLOSE_TO_TARGET_RATIO = 0.2;
const LOW_PUITS_THRESHOLD = 20;

/** "Jets proches des cibles" (règle étape 3) : seuil opérationnel choisi faute de
 *  valeur donnée dans la spécification — aucune ligne utile sous sa cible ne doit
 *  être à plus de 20% de l'écart min→cible restant pour considérer qu'on est proche
 *  de la fin. À ajuster si ça ne correspond pas à l'usage réel. */
function isCloseToTargets(state: ObjectState, overrides?: TargetOverrides): boolean {
  const usefulBelow = LINE_ORDER.filter((id) => {
    const line = LINES[id];
    if (line.role !== 'useful') return false;
    const target = effectiveTarget(id, overrides);
    return target !== null && state.values[id] < target;
  });
  if (usefulBelow.length === 0) return true;
  return usefulBelow.every((id) => {
    const line = LINES[id];
    const target = effectiveTarget(id, overrides)!;
    const span = Math.max(1, target - line.min);
    const remaining = target - state.values[id];
    return remaining / span <= CLOSE_TO_TARGET_RATIO;
  });
}

function stepUseful(state: ObjectState, counters: RecalCounters, overrides?: TargetOverrides, exoPassRate?: number): CoachAdvice {
  const candidates = RUNES.filter((r) => {
    const line = LINES[r.lineId];
    if (line.role !== 'useful') return false;
    if (meetsTarget(state, r.lineId, overrides)) return false;
    return classifyPose(r, state.values[r.lineId]) === 'normal'; // jamais d'over à cette étape (règle 4 de l'étape 3)
  });

  const score = (rune: RuneConfig): number => {
    const estimate = estimateProbability(rune, state, counters, exoPassRate);
    if (!estimate) return -Infinity;
    const line = LINES[rune.lineId];
    const target = effectiveTarget(rune.lineId, overrides)!;
    const passe = estimate.critique + estimate.neutre;
    const gainUtile = Math.min(rune.bonus, target - state.values[rune.lineId]);
    const neutreNonPaye = state.puits >= rune.weight ? 0 : estimate.neutre;
    return passe * gainUtile * line.weightPerPoint * line.importance - estimate.echec * 0.4 * rune.weight - neutreNonPaye * 90 * 0.3;
  };

  const { best, alternatives } = pickBestWithAlternatives(candidates, score);
  const recommendation = best ? toRecommendation(best, state, counters, exoPassRate) : null;
  const altRecs = alternatives.map((r) => toRecommendation(r, state, counters, exoPassRate)).filter((r): r is RuneRecommendation => !!r);

  const warning =
    state.puits < LOW_PUITS_THRESHOLD && isCloseToTargets(state, overrides)
      ? `Puits bas (${state.puits.toFixed(1)}) et objectifs presque atteints : chaque échec ou neutre non couvert risque le PM (poids ${LINES.pm.weightPerPoint}). Envisage de t'arrêter ici plutôt que de pousser les derniers points.`
      : null;

  return {
    step: 'useful',
    puits: state.puits,
    recommendation,
    alternatives: altRecs,
    reason: 'PM acquis : on remonte les lignes utiles encore sous leur objectif, sans jamais risquer un over.',
    averageAttempts: null,
    warning,
  };
}

export function getNageanneauAdvice(
  state: ObjectState,
  counters: RecalCounters,
  overrides?: TargetOverrides,
  exoPassRate?: number
): CoachAdvice {
  const urgence = stepUrgence(state, counters, exoPassRate);
  if (urgence) return urgence;

  if (state.values.pm === 0) {
    if (state.puits >= exoTargetPuits()) return stepExo(state, counters, exoPassRate);
    return stepPuits(state, counters, exoPassRate);
  }

  const allUsefulMet = LINE_ORDER.filter((id) => LINES[id].role === 'useful').every((id) => meetsTarget(state, id, overrides));
  if (allUsefulMet) {
    return {
      step: 'done',
      puits: state.puits,
      recommendation: null,
      alternatives: [],
      reason: 'PM acquis et toutes les lignes utiles ont atteint leur objectif : arrête-toi là.',
      averageAttempts: null,
      warning: null,
    };
  }

  return stepUseful(state, counters, overrides, exoPassRate);
}
