import { LINE_ORDER, LINES } from './config';
import { classifyPose, updatePuits } from './model';
import type { LineId, LineValues, ObjectState, Outcome, RecalCounters, RuneConfig } from './types';

export interface ObservedResult {
  outcome: Outcome;
  lostLines: LineId[];
  nextState: ObjectState;
  nextCounters: RecalCounters;
}

/**
 * Compare l'état avant/après une pose réellement observée (lue à l'écran ou saisie à
 * la main), met à jour le puits (formule du prompt), classe le résultat (règle
 * "Après chaque rune") et met à jour le compteur de recalage de la catégorie
 * concernée (passée + passée avec perte comptent comme une réussite pour le
 * recalage, seul l'échec ne compte pas).
 */
export function observePose(rune: RuneConfig, state: ObjectState, valuesAfter: LineValues, counters: RecalCounters): ObservedResult {
  const category = classifyPose(rune, state.values[rune.lineId]);
  const gained = valuesAfter[rune.lineId] - state.values[rune.lineId];
  const targetedGained = gained >= rune.bonus;

  const lostLines: LineId[] = LINE_ORDER.filter((id) => id !== rune.lineId && valuesAfter[id] < state.values[id]);

  const outcome: Outcome = !targetedGained ? 'echec' : lostLines.length > 0 ? 'passee_avec_perte' : 'passee';

  const puits = updatePuits(state.puits, state.values, valuesAfter);
  const nextState: ObjectState = { values: valuesAfter, puits };

  let nextCounters = counters;
  if (category) {
    const prev = counters[category];
    nextCounters = {
      ...counters,
      [category]: {
        attempts: prev.attempts + 1,
        successes: prev.successes + (outcome === 'echec' ? 0 : 1),
      },
    };
  }

  return { outcome, lostLines, nextState, nextCounters };
}

export function isGoalReached(state: ObjectState, overrides?: Partial<Record<LineId, number | null>>): boolean {
  return LINE_ORDER.filter((id) => LINES[id].role === 'useful').every((id) => {
    const target = overrides && id in overrides ? overrides[id] ?? null : LINES[id].defaultTarget;
    return target === null || state.values[id] >= target;
  }) && state.values.pm > 0;
}
