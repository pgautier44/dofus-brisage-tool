import { describe, expect, it } from 'vitest';
import { RUNE_BY_ID } from './config';
import {
  POSITIVE_WEIGHT_AT_MAX,
  classifyPose,
  displaySplit,
  estimateProbability,
  fill,
  load,
  totalWeight,
  updatePuits,
} from './model';
import { emptyRecalCounters, type LineValues, type ObjectState } from './types';

function values(overrides: Partial<LineValues>): LineValues {
  const base: LineValues = { vit: 81, agi: 21, pui: 11, dair: 5, rpt: 5, rte: 5, rfe: 5, po: 1, pm: 0, cha: 21, sag: 31, deau: 5, tac: -5 };
  return { ...base, ...overrides };
}

describe('totalWeight', () => {
  it('additionne valeur × poids/point sur toutes les lignes, malus et PM inclus', () => {
    const v = values({ dair: 7, pm: 1, tac: -4 });
    // dair: 7*5=35 (au lieu de 5*5=25, +10) ; pm: 1*90=90 ; tac: -4*4=-16 (au lieu de -5*4=-20, +4)
    const base = totalWeight(values({}));
    expect(totalWeight(v) - base).toBeCloseTo(10 + 90 + 4, 5);
  });
});

describe('POSITIVE_WEIGHT_AT_MAX', () => {
  it('vaut 425 (somme des lignes positives hors PM/Tacle à leur jet max)', () => {
    expect(POSITIVE_WEIGHT_AT_MAX).toBeCloseTo(425, 5);
  });
});

describe('updatePuits', () => {
  it('succès critique : le puits baisse du poids de la rune, plafonné à 0', () => {
    const before = values({ dair: 5 });
    const after = values({ dair: 6 }); // +1 point, poids +5, rien d'autre ne bouge
    expect(updatePuits(10, before, after)).toBeCloseTo(5, 5);
    expect(updatePuits(2, before, after)).toBe(0); // ne descend jamais sous 0
  });

  it('succès neutre payé par le puits : même effet qu\'un critique sur le puits', () => {
    const before = values({ dair: 5, sag: 35 });
    const after = values({ dair: 6, sag: 35 }); // la perte a été absorbée, sag ne bouge pas
    expect(updatePuits(10, before, after)).toBeCloseTo(5, 5);
  });

  it('échec : le puits monte du poids perdu sur les autres lignes', () => {
    const before = values({ dair: 5, sag: 35 });
    const after = values({ dair: 5, sag: 33 }); // -2 points sagesse, poids/pt 3 => -6 de poids
    expect(updatePuits(0, before, after)).toBeCloseTo(6, 5);
  });
});

describe('fill', () => {
  it('vaut 0 pour une ligne à min=max (Portée, PM)', () => {
    expect(fill('po', 1)).toBe(0);
    expect(fill('pm', 0)).toBe(0);
  });

  it('progresse linéairement entre min et max pour une ligne normale', () => {
    expect(fill('dair', 5)).toBe(0);
    expect(fill('dair', 6)).toBeCloseTo(0.5, 5);
    expect(fill('dair', 7)).toBe(1);
  });
});

describe('load', () => {
  it('vaut 0 quand toutes les lignes positives sont à 0', () => {
    expect(load(values({ vit: 0, agi: 0, pui: 0, dair: 0, rpt: 0, rte: 0, rfe: 0, po: 0, cha: 0, sag: 0, deau: 0 }))).toBe(0);
  });

  it('vaut 1 quand toutes les lignes positives (hors PM/Tacle) sont à leur max', () => {
    expect(load(values({ vit: 120, agi: 30, pui: 15, dair: 7, rpt: 7, rte: 7, rfe: 7, po: 1, cha: 30, sag: 40, deau: 7 }))).toBeCloseTo(1, 5);
  });

  it("ignore le PM et le malus Tacle", () => {
    const withoutPm = load(values({ pm: 0 }));
    const withPm = load(values({ pm: 1 }));
    expect(withoutPm).toBeCloseTo(withPm, 10);
  });
});

describe('classifyPose', () => {
  it("l'exo est toujours catégorisé 'exo', peu importe la valeur actuelle", () => {
    expect(classifyPose(RUNE_BY_ID.gaPme, 0)).toBe('exo');
  });

  it("'normal' quand la pose ne dépasse pas le jet max", () => {
    expect(classifyPose(RUNE_BY_ID.doAir, 5)).toBe('normal'); // 5+1=6 <= max 7
  });

  it("'over' quand la pose dépasse le max mais reste sous le plafond de 101 de poids over", () => {
    // sag à 40 (max) + Sa(+1, poids 3) => over de 1 point * poids/pt 3 = 3 <= 101
    expect(classifyPose(RUNE_BY_ID.sa, 40)).toBe('over');
  });

  it('null (pose interdite) quand le poids over dépasse 101', () => {
    // sag à 40 + Ra Sa (+10, poids/pt sagesse = 3) => over de 10*3=30... pas assez pour dépasser;
    // on vérifie plutôt avec une ligne à fort poids/pt : rpt (poids/pt 6) à son max 7 + un bonus fictif
    // énorme ferait dépasser 101. On simule via un rune ad hoc en repoussant le raisonnement sur rpt.
    const bigOver = { id: 'test', label: 'test', lineId: 'rpt' as const, bonus: 20, weight: 6, levelRequired: 1 };
    // 7 (max) + 20 = 27 ; over = 20 points * poids/pt 6 = 120 > 101
    expect(classifyPose(bigOver, 7)).toBeNull();
  });
});

describe('estimateProbability', () => {
  const counters = emptyRecalCounters();

  it('baisse avec le fill et le load pour une pose normale', () => {
    const lowFillLowLoad: ObjectState = { values: values({ dair: 5 }), puits: 0 };
    const highFillHighLoad: ObjectState = {
      values: values({ dair: 6, vit: 120, agi: 30, pui: 15, rpt: 7, rte: 7, rfe: 7, cha: 30, sag: 40, deau: 7 }),
      puits: 0,
    };
    const low = estimateProbability(RUNE_BY_ID.doAir, lowFillLowLoad, counters)!;
    const high = estimateProbability(RUNE_BY_ID.doAir, highFillHighLoad, counters)!;
    expect(high.critique).toBeLessThan(low.critique);
  });

  it('exo : proche de exoPassRate/2 sur chaque composante sans historique', () => {
    const state: ObjectState = { values: values({}), puits: 90 };
    const est = estimateProbability(RUNE_BY_ID.gaPme, state, counters, 0.02)!;
    expect(est.critique).toBeCloseTo(0.01, 2);
    expect(est.neutre).toBeCloseTo(0.01, 2);
  });

  it('le recalage tire la probabilité vers le taux de réussite observé', () => {
    const state: ObjectState = { values: values({}), puits: 90 };
    const noHistory = estimateProbability(RUNE_BY_ID.gaPme, state, counters, 0.02)!;
    const badHistory = {
      ...counters,
      exo: { attempts: 150, successes: 0 }, // beaucoup d'échecs observés
    };
    const recalled = estimateProbability(RUNE_BY_ID.gaPme, state, badHistory, 0.02)!;
    expect(recalled.critique + recalled.neutre).toBeLessThan(noHistory.critique + noHistory.neutre);
  });
});

describe('displaySplit', () => {
  it('neutre devient "sans perte" quand le puits couvre le poids de la rune', () => {
    const estimate = { category: 'normal' as const, modelCritique: 0.5, modelNeutre: 0.2, critique: 0.5, neutre: 0.2, echec: 0.3 };
    const covered = displaySplit(estimate, 10, 5);
    expect(covered.passeSansPerte).toBeCloseTo(0.7, 5);
    expect(covered.passeAvecPerte).toBe(0);

    const uncovered = displaySplit(estimate, 2, 5);
    expect(uncovered.passeSansPerte).toBeCloseTo(0.5, 5);
    expect(uncovered.passeAvecPerte).toBeCloseTo(0.2, 5);
  });

  it("l'échec affiché ne dépend jamais du puits", () => {
    const estimate = { category: 'normal' as const, modelCritique: 0.5, modelNeutre: 0.2, critique: 0.5, neutre: 0.2, echec: 0.3 };
    expect(displaySplit(estimate, 0, 5).echec).toBe(0.3);
    expect(displaySplit(estimate, 1000, 5).echec).toBe(0.3);
  });
});
