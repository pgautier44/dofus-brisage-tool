import { describe, expect, it } from 'vitest';
import { getNageanneauAdvice } from './coach';
import { RUNE_BY_ID } from './config';
import { emptyRecalCounters, type LineValues, type ObjectState } from './types';

function values(overrides: Partial<LineValues>): LineValues {
  const base: LineValues = { vit: 81, agi: 21, pui: 11, dair: 5, rpt: 5, rte: 5, rfe: 5, po: 1, pm: 0, cha: 21, sag: 31, deau: 5, tac: -5 };
  return { ...base, ...overrides };
}

describe('getNageanneauAdvice', () => {
  const counters = emptyRecalCounters();

  it('urgence : recommande Po dès que la Portée est à 0, quel que soit le reste', () => {
    const state: ObjectState = { values: values({ po: 0, pm: 1 }), puits: 50 };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.step).toBe('urgence');
    expect(advice.recommendation?.rune.id).toBe('po');
  });

  it("étape puits : tant que pm=0 et puits < 90, ne recommande qu'une rune réserve (Chance/Sagesse/Dommages Eau) de poids <= 15", () => {
    const state: ObjectState = { values: values({}), puits: 0 };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.step).toBe('puits');
    expect(['cha', 'sag', 'deau']).toContain(advice.recommendation?.rune.lineId);
    expect(advice.recommendation!.rune.weight).toBeLessThanOrEqual(15);
  });

  it("étape puits : ne recommande jamais une ligne utile (vitalité, agilité, ...)", () => {
    const state: ObjectState = { values: values({}), puits: 0 };
    const advice = getNageanneauAdvice(state, counters);
    const usefulLineIds = ['vit', 'agi', 'pui', 'dair', 'rpt', 'rte', 'rfe'];
    expect(usefulLineIds).not.toContain(advice.recommendation?.rune.lineId);
    advice.alternatives.forEach((a) => expect(usefulLineIds).not.toContain(a.rune.lineId));
  });

  it('étape exo : dès que puits >= 90 et pm=0, recommande Ga Pme et annonce un nombre moyen d\'essais', () => {
    const state: ObjectState = { values: values({}), puits: 90 };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.step).toBe('exo');
    expect(advice.recommendation?.rune.id).toBe('gaPme');
    expect(advice.averageAttempts).not.toBeNull();
    expect(advice.averageAttempts).toBeGreaterThan(1);
  });

  it('étape lignes utiles : une fois pm=1, ne recommande plus jamais Ga Pme ni une rune réserve', () => {
    const state: ObjectState = { values: values({ pm: 1, dair: 5 }), puits: 50 };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.step).toBe('useful');
    expect(advice.recommendation?.rune.id).not.toBe('gaPme');
    expect(['cha', 'sag', 'deau']).not.toContain(advice.recommendation?.rune.lineId);
  });

  it("étape lignes utiles : jamais d'over, même quand une grosse rune serait disponible", () => {
    // pui à 14 (cible et max à 15) : Pa Pui (+3) et Ra Pui (+10) dépasseraient le max (over,
    // interdit à cette étape) ; seule Pui (+1) reste une pose valide sur cette ligne.
    const state: ObjectState = {
      values: values({ pm: 1, vit: 120, agi: 30, pui: 14, dair: 7, rpt: 7, rte: 5, rfe: 5 }),
      puits: 50,
    };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.recommendation?.rune.lineId).toBe('pui');
    expect(advice.recommendation?.rune.id).toBe('pui'); // pas paPui ni raPui
  });

  it('avertissement : puits bas + objectifs presque atteints => avertit de s\'arrêter', () => {
    const state: ObjectState = {
      values: values({ pm: 1, vit: 119, agi: 30, pui: 15, dair: 7, rpt: 7, rte: 5, rfe: 5 }), // vit à 1 point de sa cible (120)
      puits: 5,
    };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.warning).not.toBeNull();
  });

  it("terminé : pm=1 et toutes les lignes utiles à leur cible => s'arrêter, aucune rune recommandée", () => {
    const state: ObjectState = {
      values: values({ pm: 1, vit: 120, agi: 30, pui: 15, dair: 7, rpt: 7, rte: 5, rfe: 5 }),
      puits: 10,
    };
    const advice = getNageanneauAdvice(state, counters);
    expect(advice.step).toBe('done');
    expect(advice.recommendation).toBeNull();
  });

  it('les cibles personnalisées (overrides) remplacent les cibles par défaut', () => {
    const state: ObjectState = {
      values: values({ pm: 1, vit: 120, agi: 30, pui: 15, dair: 7, rpt: 7, rte: 5, rfe: 5 }),
      puits: 10,
    };
    // on vise plus haut sur rte (6 au lieu de 5) : ne doit plus être "terminé"
    const advice = getNageanneauAdvice(state, emptyRecalCounters(), { rte: 6 });
    expect(advice.step).toBe('useful');
    expect(advice.recommendation?.rune.lineId).toBe('rte');
  });
});

describe('cohérence des runes de configuration', () => {
  it('Ga Pme pèse 90 (poids de forgemagie, pas un poids d\'inventaire)', () => {
    expect(RUNE_BY_ID.gaPme.weight).toBe(90);
  });
});
