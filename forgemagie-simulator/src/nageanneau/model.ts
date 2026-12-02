import { LINE_ORDER, LINES } from './config';
import type { LineId, LineValues, ObjectState, ProbabilityEstimate, RecalCounters, RuneCategory, RuneConfig } from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Poids total de l'objet : Σ (valeur × poids/point) sur TOUTES les lignes, PM et
 *  malus inclus (le malus compte déjà négatif car sa valeur elle-même est négative).
 *  Base du calcul du puits (règle 2 du prompt). */
export function totalWeight(values: LineValues): number {
  return LINE_ORDER.reduce((sum, id) => sum + values[id] * LINES[id].weightPerPoint, 0);
}

const POSITIVE_NON_PM_LINES: LineId[] = LINE_ORDER.filter((id) => id !== 'pm' && id !== 'tac');

/** Poids total restreint aux lignes "positives" (ni PM, ni le malus Tacle) — sert au
 *  calcul de `load`. */
export function positiveWeight(values: LineValues): number {
  return POSITIVE_NON_PM_LINES.reduce((sum, id) => sum + values[id] * LINES[id].weightPerPoint, 0);
}

/** Poids total si toutes les lignes positives (hors PM/Tacle) étaient à leur jet max —
 *  le dénominateur de `load`. Constante de l'objet, calculée une fois. */
export const POSITIVE_WEIGHT_AT_MAX = POSITIVE_NON_PM_LINES.reduce((sum, id) => sum + LINES[id].max * LINES[id].weightPerPoint, 0);

/** Met à jour le puits après une pose observée, par delta de poids total (règle 2) :
 *  puits = max(0, puits_avant + poids_total_avant − poids_total_après). */
export function updatePuits(puitsBefore: number, valuesBefore: LineValues, valuesAfter: LineValues): number {
  const delta = totalWeight(valuesBefore) - totalWeight(valuesAfter);
  return Math.max(0, puitsBefore + delta);
}

/** `fill` : avancement de la ligne dans sa fourchette, 0 si absente ou si min = max
 *  (ex: Portée, PM). */
export function fill(lineId: LineId, currentValue: number): number {
  const line = LINES[lineId];
  if (line.max === line.min) return 0;
  return clamp((currentValue - line.min) / (line.max - line.min), 0, 1);
}

/** `load` : charge actuelle de l'objet par rapport à son maximum théorique (lignes
 *  positives hors PM/Tacle), borné à [0 ; 1,5]. */
export function load(values: LineValues): number {
  if (POSITIVE_WEIGHT_AT_MAX <= 0) return 0;
  return clamp(positiveWeight(values) / POSITIVE_WEIGHT_AT_MAX, 0, 1.5);
}

/** Part du poids positif actuel porté par les lignes "utiles" (importance ≥ 1, hors
 *  PM/Tacle) — sert au score de l'étape "monter le puits". */
export function usefulSharePositive(values: LineValues): number {
  const total = positiveWeight(values);
  if (total <= 0) return 0;
  const usefulWeight = POSITIVE_NON_PM_LINES.filter((id) => LINES[id].importance >= 1).reduce(
    (sum, id) => sum + values[id] * LINES[id].weightPerPoint,
    0
  );
  return clamp(usefulWeight / total, 0, 1);
}

/** Poids de la portion "over" d'une pose (points au-delà du max de la ligne), null si
 *  la pose ne dépasse pas le max. */
function overWeight(line: { max: number; weightPerPoint: number }, currentValue: number, bonus: number): number | null {
  const over = currentValue + bonus - line.max;
  return over > 0 ? over * line.weightPerPoint : null;
}

/** Plafond de poids cumulé en over/exo sur une même ligne (règle 4). Au-delà, on
 *  n'offre plus cette pose du tout. */
export const OVER_WEIGHT_CAP = 101;

/** Catégorise une pose prospective (ligne + valeur actuelle + bonus de la rune
 *  candidate). Renvoie null si la pose dépasse le plafond over/exo et ne doit donc
 *  jamais être proposée. */
export function classifyPose(rune: RuneConfig, currentValue: number): RuneCategory | null {
  const line = LINES[rune.lineId];
  if (line.role === 'exo') return 'exo';
  const ow = overWeight(line, currentValue, rune.bonus);
  if (ow === null) return 'normal';
  return ow <= OVER_WEIGHT_CAP ? 'over' : null;
}

/** Probabilité de réussite "passer" par défaut pour une exo (ligne absente) —
 *  modifiable par l'utilisateur (ce n'est pas une formule connue d'Ankama, juste un
 *  point de départ avant recalage par l'observé). */
export const DEFAULT_EXO_PASS_RATE = 0.02;

/** Poids de confiance par catégorie pour le recalage bayésien (règle "Recalage") :
 *  plus K est grand, plus il faut d'essais observés pour s'écarter du modèle de
 *  départ. 150 pour l'exo reflète qu'un seul essai ne doit presque rien changer (la
 *  probabilité réelle est de toute façon très basse et très bruitée). */
const RECAL_K: Record<RuneCategory, number> = { normal: 20, over: 20, exo: 150 };

/**
 * Estime la probabilité de critique/neutre/échec d'une pose, catégorie par
 * catégorie (règle "Modèle d'estimation des chances"), puis recale le total
 * "passe" (critique + neutre) par l'historique réellement observé pour cette
 * catégorie, en conservant la répartition critique/neutre du modèle de départ
 * (le prompt ne précise pas comment scinder le recalage, c'est l'interprétation la
 * plus simple qui reste cohérente avec un recalage "global passe/échec").
 */
export function estimateProbability(
  rune: RuneConfig,
  state: ObjectState,
  counters: RecalCounters,
  exoPassRate: number = DEFAULT_EXO_PASS_RATE
): ProbabilityEstimate | null {
  const line = LINES[rune.lineId];
  const currentValue = state.values[rune.lineId];
  const category = classifyPose(rune, currentValue);
  if (category === null) return null;

  const f = fill(rune.lineId, currentValue);
  const l = load(state.values);
  const w = rune.weight;

  let modelCritique: number;
  let modelNeutre: number;
  if (category === 'exo') {
    modelCritique = exoPassRate / 2;
    modelNeutre = exoPassRate / 2;
  } else if (category === 'over') {
    modelCritique = clamp(0.18 - 0.1 * l - 0.001 * w, 0.02, 0.3);
    modelNeutre = 0.12;
  } else {
    modelCritique = clamp(0.62 - 0.3 * f - 0.15 * l - 0.0015 * w, 0.05, 0.8);
    modelNeutre = clamp(0.22 + 0.05 * f, 0.05, 0.4);
  }
  void line; // conservé pour lisibilité/debug, pas utilisé directement ici

  const modelPasse = modelCritique + modelNeutre;
  const { attempts, successes } = counters[category];
  const k = RECAL_K[category];
  const recalPasse = clamp((modelPasse * k + successes) / (k + attempts), 0, 1);

  const ratio = modelPasse > 0 ? modelCritique / modelPasse : 0.5;
  const critique = recalPasse * ratio;
  const neutre = recalPasse * (1 - ratio);
  const echec = clamp(1 - critique - neutre, 0, 1);

  return { category, modelCritique, modelNeutre, critique, neutre, echec };
}

/** Répartition d'affichage (règle "Affichage pour chaque rune") : l'échec ne dépend
 *  pas du puits (il n'évite que la perte d'un succès neutre, pas l'échec lui-même) ;
 *  seul le neutre bascule en "sans perte" si le puits couvre le poids de la rune. */
export function displaySplit(estimate: ProbabilityEstimate, puits: number, runeWeight: number) {
  const couvert = puits >= runeWeight;
  const passeSansPerte = couvert ? estimate.critique + estimate.neutre : estimate.critique;
  const passeAvecPerte = couvert ? 0 : estimate.neutre;
  return { passeSansPerte, passeAvecPerte, echec: estimate.echec };
}
