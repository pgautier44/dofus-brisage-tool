import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { saveFamiliersData } from './familiers-storage.mjs';

/** Faux client Supabase : une seule ligne en mémoire. */
function client(ligne, { lectureEnPanne = false } = {}) {
  const ecrits = [];
  return {
    ecrits,
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => (lectureEnPanne ? { data: null, error: new Error('réseau') } : { data: { data: ligne }, error: null }) }) }),
      update: (v) => ({ eq: async () => { ecrits.push(v.data); return { error: null }; } }),
    }),
  };
}

describe('saveFamiliersData', () => {
  test("conserve les données de l'outil principal", async () => {
    const c = client({ jewels: [{ id: 'j' }], familiersVentes: [{ id: 'v1' }] });
    assert.deepEqual(await saveFamiliersData(c, { familiersVentes: [{ id: 'v2' }] }), { ok: true });
    assert.deepEqual(c.ecrits[0].jewels, [{ id: 'j' }]);
    assert.deepEqual(c.ecrits[0].familiersVentes.map((v) => v.id).sort(), ['v1', 'v2']);
  });

  test("n'écrit rien si le serveur n'a pas pu être relu", async () => {
    const c = client({ jewels: [{ id: 'j' }] }, { lectureEnPanne: true });
    assert.deepEqual(await saveFamiliersData(c, { familiersVentes: [] }), { ok: false });
    assert.equal(c.ecrits.length, 0);
  });
});
