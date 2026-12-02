import { describe, expect, it } from 'vitest';
import { RUNE_BY_ID } from './config';
import { isGoalReached, observePose } from './observe';
import { emptyRecalCounters, type LineValues, type ObjectState } from './types';

function values(overrides: Partial<LineValues>): LineValues {
  const base: LineValues = { vit: 81, agi: 21, pui: 11, dair: 5, rpt: 5, rte: 5, rfe: 5, po: 1, pm: 0, cha: 21, sag: 31, deau: 5, tac: -5 };
  return { ...base, ...overrides };
}

describe('observePose', () => {
  it('classe "passee" quand la ligne visée gagne son bonus et rien d\'autre ne bouge', () => {
    const state: ObjectState = { values: values({ dair: 5 }), puits: 0 };
    const after = values({ dair: 6 });
    const result = observePose(RUNE_BY_ID.doAir, state, after, emptyRecalCounters());
    expect(result.outcome).toBe('passee');
    expect(result.lostLines).toEqual([]);
  });

  it('classe "passee_avec_perte" quand la ligne visée gagne son bonus mais qu\'une autre baisse', () => {
    const state: ObjectState = { values: values({ dair: 5, sag: 35 }), puits: 0 };
    const after = values({ dair: 6, sag: 33 });
    const result = observePose(RUNE_BY_ID.doAir, state, after, emptyRecalCounters());
    expect(result.outcome).toBe('passee_avec_perte');
    expect(result.lostLines).toEqual(['sag']);
  });

  it("classe \"echec\" quand la ligne visée ne gagne pas son bonus, même si rien d'autre ne baisse", () => {
    const state: ObjectState = { values: values({ dair: 5 }), puits: 0 };
    const after = values({ dair: 5 });
    const result = observePose(RUNE_BY_ID.doAir, state, after, emptyRecalCounters());
    expect(result.outcome).toBe('echec');
  });

  it('met à jour les compteurs de recalage de la catégorie concernée', () => {
    const state: ObjectState = { values: values({}), puits: 90 };
    const after = values({}); // échec de l'exo : pm reste à 0
    const result = observePose(RUNE_BY_ID.gaPme, state, after, emptyRecalCounters());
    expect(result.nextCounters.exo.attempts).toBe(1);
    expect(result.nextCounters.exo.successes).toBe(0);
  });

  it('un échec compte comme une tentative mais pas une réussite', () => {
    const state: ObjectState = { values: values({ dair: 5, sag: 35 }), puits: 0 };
    const after = values({ dair: 5, sag: 33 });
    const result = observePose(RUNE_BY_ID.doAir, state, after, emptyRecalCounters());
    expect(result.nextCounters.normal.attempts).toBe(1);
    expect(result.nextCounters.normal.successes).toBe(0);
  });
});

describe('isGoalReached', () => {
  it('faux tant que le PM n\'est pas acquis, même si toutes les lignes utiles sont à leur cible', () => {
    const state: ObjectState = {
      values: values({ pm: 0, vit: 120, agi: 30, pui: 15, dair: 7, rpt: 7, rte: 5, rfe: 5 }),
      puits: 0,
    };
    expect(isGoalReached(state)).toBe(false);
  });

  it('vrai quand le PM est acquis et toutes les lignes utiles sont à leur cible', () => {
    const state: ObjectState = {
      values: values({ pm: 1, vit: 120, agi: 30, pui: 15, dair: 7, rpt: 7, rte: 5, rfe: 5 }),
      puits: 0,
    };
    expect(isGoalReached(state)).toBe(true);
  });
});
