import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { operations } from './familiers-calc.mjs';
import { parsePrix, parseCollage, normalizeNom, allEffectiveResources, calcReadyResources, effectiveFamiliers, formatKamas, aVerifier, classement, planAvecAchats, comparerNiveaux, rechercheNiveaux } from './familiers-domain.mjs';

describe('parsePrix', () => {
  const cas = [
    ['5 300 000', 5300000],
    ['5.300.000', 5300000],
    ['5,3M', 5300000],
    ['5M3', 5300000],
    ['300k', 300000],
    ['8 026 931', 8026931],
    ['1600000', 1600000],
  ];
  for (const [entree, attendu] of cas) {
    test(`"${entree}" -> ${attendu}`, () => {
      const { valeur, erreur } = parsePrix(entree);
      assert.equal(erreur, undefined, erreur);
      assert.equal(valeur, attendu);
    });
  }

  test('refuse un prix négatif', () => {
    const { erreur } = parsePrix('-500');
    assert.ok(erreur);
  });

  test('refuse un texte illisible', () => {
    const { erreur } = parsePrix('abc');
    assert.ok(erreur);
  });

  test('refuse une chaîne vide', () => {
    const { erreur } = parsePrix('');
    assert.ok(erreur);
  });
});

describe('normalizeNom', () => {
  test('ignore accents, casse et espaces multiples', () => {
    assert.equal(normalizeNom('Écharpe  Dorée'), 'echarpe doree');
    assert.equal(normalizeNom('kokulte'), normalizeNom('Kokulte'));
  });
});

describe('parseCollage', () => {
  const familiers = [{ nom: 'Kokulte' }, { nom: 'Balafreux' }];

  test('reconnaît "Nom Prix" malgré accents/casse', () => {
    const { reconnues, nonReconnues } = parseCollage('kokulte 8 026 931\nBALAFREUX 300k', familiers);
    assert.equal(reconnues.length, 2);
    assert.equal(nonReconnues.length, 0);
    assert.equal(reconnues[0].familier.nom, 'Kokulte');
    assert.equal(reconnues[0].prix, 8026931);
    assert.equal(reconnues[1].prix, 300000);
  });

  test('signale les lignes non reconnues (nom absent du catalogue)', () => {
    const { reconnues, nonReconnues } = parseCollage('Inconnu 5000\nKokulte 100', familiers);
    assert.equal(reconnues.length, 1);
    assert.equal(nonReconnues.length, 1);
    assert.equal(nonReconnues[0], 'Inconnu 5000');
  });
});

describe('allEffectiveResources', () => {
  const catalogue = [{ nom: 'Test', type: 'Os', niveau: 50, monstre: true, xp: 10, lot: 5, prixLot: 100, datePrix: '2026-01-01' }];

  test('sans override, renvoie les valeurs du catalogue', () => {
    const [r] = allEffectiveResources(catalogue, []);
    assert.equal(r.prixLot, 100);
    assert.equal(r.indisponible, false);
    assert.equal(r.stock, null);
  });

  test('un override de prix confirmé récent prime sur le catalogue', () => {
    const now = Date.now();
    const overrides = [{ id: 'Test', prixLot: 250, confirmedAt: new Date(now).toISOString() }];
    const [r] = allEffectiveResources(catalogue, overrides, now);
    assert.equal(r.prixLot, 250);
    assert.equal(r.confirmed, true);
  });

  test('indisponible expire après 24h', () => {
    const now = Date.now();
    const vieux = new Date(now - 25 * 60 * 60 * 1000).toISOString();
    const overrides = [{ id: 'Test', indisponible: true, indisponibleAt: vieux }];
    const [r] = allEffectiveResources(catalogue, overrides, now);
    assert.equal(r.indisponible, false);
  });

  test('indisponible actif dans les 24h', () => {
    const now = Date.now();
    const recent = new Date(now - 1000).toISOString();
    const overrides = [{ id: 'Test', indisponible: true, indisponibleAt: recent }];
    const [r] = allEffectiveResources(catalogue, overrides, now);
    assert.equal(r.indisponible, true);
  });
});

describe('effectiveFamiliers', () => {
  const catalogue = [{ nom: 'Kokulte', prixMoyen: 100, releveLe: '2026-01-01', annonces: [{ niveau: 0, prix: 10 }, { niveau: null, prix: 20 }] }];

  test('une correction de niveau sur une annonce "capture" (niveau null) est appliquée', () => {
    const overrides = [{ id: 'Kokulte#1', familierNom: 'Kokulte', niveau: 70, prix: 20 }];
    const [f] = effectiveFamiliers(catalogue, overrides, []);
    assert.equal(f.annonces[1].niveau, 70);
    assert.equal(f.annonces[0].niveau, 0); // inchangée
  });

  test('une annonce ajoutée par l\'utilisateur (id non catalogué) s\'ajoute à la liste', () => {
    const overrides = [{ id: 'nouvelle-1', familierNom: 'Kokulte', niveau: 50, prix: 999 }];
    const [f] = effectiveFamiliers(catalogue, overrides, []);
    assert.equal(f.annonces.length, 3);
    assert.ok(f.annonces.some((a) => a.niveau === 50 && a.prix === 999));
  });

  test('favori et prixMoyen peuvent être écrasés par familierMeta', () => {
    const meta = [{ id: 'Kokulte', favori: true, prixMoyen: 12345 }];
    const [f] = effectiveFamiliers(catalogue, [], meta);
    assert.equal(f.favori, true);
    assert.equal(f.prixMoyen, 12345);
  });
});

describe('aVerifier', () => {
  const seuil = 1000;

  test('reste "à vérifier" tant qu\'il n\'a qu\'un seul niveau de prix connu', () => {
    const f = { nom: 'Test', prixMoyen: 2000, annonces: [{ niveau: 20, prix: 500 }] };
    assert.equal(aVerifier([f], seuil).length, 1);
  });

  test('sort de "à vérifier" avec deux niveaux différents, même si ce n\'est pas 0 et 100 (pas toujours un exemplaire au niveau 0 en vente)', () => {
    const f = { nom: 'Test', prixMoyen: 2000, annonces: [{ niveau: 20, prix: 500 }, { niveau: 80, prix: 900 }] };
    assert.equal(aVerifier([f], seuil).length, 0);
  });

  test('reste "à vérifier" si le prix moyen est sous le seuil (peu prometteur, pas "à vérifier")', () => {
    const f = { nom: 'Test', prixMoyen: 500, annonces: [] };
    assert.equal(aVerifier([f], seuil).length, 0);
  });
});

describe('classement', () => {
  test("classe un familier même sans annonce au niveau 0 (achat possible à un autre niveau)", () => {
    const ressources = [{ nom: 'Croquette enrichie', xp: 500, lot: 100, prixLot: 3149000, stock: null, indisponible: false }];
    const xpNiveaux = Array.from({ length: 101 }, (_, i) => i * 100);
    const familier = {
      nom: 'Test', annonces: [{ niveau: 20, prix: 100000 }, { niveau: 50, prix: 300000 }],
    };
    const lignes = classement([familier], ressources, xpNiveaux);
    assert.equal(lignes.length, 1);
    assert.equal(lignes[0].operation.de, 20);
    assert.equal(lignes[0].operation.a, 50);
  });
});

describe('formatKamas', () => {
  test('formate en séparateurs français (milliers, sans décimale)', () => {
    const formate = formatKamas(1763155);
    assert.equal(formate.replace(/[\s\u00a0\u202f]/g, ''), '1763155');
    assert.equal(formate.includes('.'), false);
  });
  test('tiret pour null/undefined/NaN', () => {
    assert.equal(formatKamas(null), '—');
    assert.equal(formatKamas(undefined), '—');
    assert.equal(formatKamas(NaN), '—');
  });
});

describe('planAvecAchats', () => {
  const res = (nom, prixLot) => ({ nom, xp: 100, lot: 10, prixLot, stock: null, indisponible: false });
  const base = [res('A', 1000), res('B', 2000), res('C', 3000), res('D', 4000), res('E', 5000)];
  const parNom = (rs) => new Map(rs.map((r) => [r.nom, r]));
  const xp = (plan) => plan.lignes.reduce((s, l) => s + l.quantite * l.ressource.xp, 0);
  const fige = (l) => ({ lots: l.lots, quantite: l.quantite, cout: l.cout });
  const initial = planAvecAchats(100000, base, {}, parNom(base));
  const achetes = { A: fige(initial.lignes[0]) };

  test('cocher une ligne ne change aucune quantité', () => {
    const plan = planAvecAchats(100000, base, achetes, parNom(base));
    assert.deepEqual(plan.lignes.map((l) => [l.ressource.nom, l.quantite]), initial.lignes.map((l) => [l.ressource.nom, l.quantite]));
    assert.deepEqual(plan.lignes.map((l) => l.achetee), [true, false, false, false]);
  });

  test('une ressource achetée reste acquise, à son prix payé, même si elle devient hors de prix', () => {
    const chers = [res('A', 900000), ...base.slice(1)];
    const plan = planAvecAchats(100000, chers, achetes, parNom(chers));
    const lignesA = plan.lignes.filter((l) => l.ressource.nom === 'A');
    assert.equal(lignesA.length, 1);
    assert.equal(lignesA[0].achetee, true);
    assert.equal(lignesA[0].cout, achetes.A.cout);
    assert.ok(plan.complet);
    assert.ok(xp(plan) >= 100000 && xp(plan) < 102000);
  });

  test('tout acheté : plus rien à acheter', () => {
    const tout = { A: { lots: 100, quantite: 1000, cout: 100000 } };
    const plan = planAvecAchats(100000, base, tout, parNom(base));
    assert.deepEqual(plan.lignes.map((l) => l.ressource.nom), ['A']);
    assert.ok(plan.complet);
  });
});

describe('comparerNiveaux', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
  const toutes = allEffectiveResources(catalogue.ressources, []);
  const pretes = calcReadyResources(toutes);
  const parNom = new Map(toutes.map((r) => [r.nom, r]));
  const kokulte = { nom: 'Kokulte', annonces: [{ niveau: 0, prix: 1600000 }, { niveau: 100, prix: 8099996 }] };
  const avec = (niveau, prix) => ({ ...kokulte, annonces: [...kokulte.annonces, { niveau, prix }] });
  const comparer = (f, achat) => comparerNiveaux(f, 0, pretes, catalogue.xpNiveaux, parNom, achat);

  test('mêmes bénéfices que operations()', () => {
    const f = avec(80, 5000000);
    for (const l of comparer(f).filter((x) => x.benefice != null)) {
      const op = operations(f, pretes, catalogue.xpNiveaux).find((o) => o.de === 0 && o.a === l.niveau);
      assert.ok(Math.abs(op.benefice - l.benefice) < 0.01);
    }
  });

  test('le prix à battre est exactement le seuil où le niveau 80 devient meilleur', () => {
    const l80 = comparer(kokulte).find((l) => l.niveau === 80);
    assert.equal(comparer(avec(80, l80.aBattre)).find((l) => l.meilleur).niveau, 80);
    assert.equal(comparer(avec(80, l80.aBattre - 2)).find((l) => l.meilleur).niveau, 100);
  });

  test("toute la nourriture déjà achetée : s'arrêter avant ne fait rien économiser", () => {
    const plan = operations(kokulte, pretes, catalogue.xpNiveaux)[0].plan;
    const nourritureAchetee = Object.fromEntries(plan.lignes.map((l) => [l.ressource.nom, { lots: l.lots, quantite: l.quantite, cout: l.cout }]));
    const lignes = comparer(kokulte, { nourritureAchetee });
    const [l80, l100] = [80, 100].map((n) => lignes.find((l) => l.niveau === n));
    assert.equal(l80.nourriture, l100.nourriture);
    assert.ok(l80.aBattre >= 8099996);
  });
});

describe('rechercheNiveaux', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
  const toutes = allEffectiveResources(catalogue.ressources, []);
  const pretes = calcReadyResources(toutes);
  const parNom = new Map(toutes.map((r) => [r.nom, r]));
  const at = new Date().toISOString();

  /** Répond comme le ferait un joueur devant l'HDV, avec un prix réel par niveau. */
  const jouer = (hdv) => {
    const annonces = [{ niveau: 0, prix: 1600000 }, { niveau: 100, prix: hdv[100] }];
    const reponses = {};
    let questions = 0;
    for (;;) {
      const lignes = comparerNiveaux({ annonces }, 0, pretes, catalogue.xpNiveaux, parNom);
      const r = rechercheNiveaux(lignes, reponses);
      if (!r.question) return { niveau: r.meilleur.niveau, questions };
      questions += 1;
      assert.ok(questions <= 9);
      const { niveau, aBattre } = r.question;
      if (hdv[niveau] == null) reponses[niveau] = { aucun: true, at };
      else if (hdv[niveau] >= aBattre) annonces.push({ niveau, prix: hdv[niveau] });
      else reponses[niveau] = { prixMax: aBattre - 1, at };
    }
  };
  /** Référence : tous les prix connus d'avance. */
  const complet = (hdv) => {
    const annonces = [{ niveau: 0, prix: 1600000 }, ...Object.entries(hdv).filter(([, p]) => p != null).map(([n, prix]) => ({ niveau: Number(n), prix }))];
    return comparerNiveaux({ annonces }, 0, pretes, catalogue.xpNiveaux, parNom).find((l) => l.meilleur).niveau;
  };

  test('trouve le même niveau que si tous les prix étaient saisis', () => {
    let graine = 7;
    const alea = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
    const trouves = new Set();
    for (let i = 0; i < 60; i++) {
      const hdv = {};
      let prix = 8099996;
      for (let n = 100; n >= 10; n -= 10) {
        hdv[n] = n < 100 && alea() < 0.15 ? null : Math.round(prix);
        prix *= 0.65 + 0.35 * alea();
      }
      const { niveau } = jouer(hdv);
      assert.equal(niveau, complet(hdv));
      trouves.add(niveau);
    }
    assert.ok(trouves.size >= 4);
  });

  test('un niveau 30 peut gagner', () => {
    assert.equal(jouer({ 100: 8099996, 90: 5200000, 80: 4100000, 70: 3650000, 60: 3520000, 50: 3460000, 40: 3445000, 30: 3444000, 20: 2000000, 10: 1700000 }).niveau, 30);
  });

  test("s'arrête dès que les niveaux restants ne peuvent plus gagner", () => {
    const annonces = [{ niveau: 0, prix: 1600000 }, { niveau: 80, prix: 3400000 }, { niveau: 100, prix: 8099996 }];
    const lignes = comparerNiveaux({ annonces }, 0, pretes, catalogue.xpNiveaux, parNom);
    const r = rechercheNiveaux(lignes, { 90: { prixMax: 5300000, at } });
    assert.equal(r.question, null);
    assert.equal(r.meilleur.niveau, 100);
  });

  test('un "Non" de plus de 3 jours est redemandé', () => {
    const annonces = [{ niveau: 0, prix: 1600000 }, { niveau: 100, prix: 8099996 }];
    const lignes = comparerNiveaux({ annonces }, 0, pretes, catalogue.xpNiveaux, parNom);
    assert.equal(rechercheNiveaux(lignes, { 90: { prixMax: 5300000, at } }).question.niveau, 80);
    assert.equal(rechercheNiveaux(lignes, { 90: { prixMax: 5300000, at: '2020-01-01T00:00:00Z' } }).question.niveau, 90);
  });
});

describe('niveau plus en vente', () => {
  test('un prix mis à 0 retire le niveau du calcul et n\'est pas redemandé', () => {
    const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
    const toutes = allEffectiveResources(catalogue.ressources, []);
    const pretes = calcReadyResources(toutes);
    const [f] = effectiveFamiliers(
      [{ nom: 'X', annonces: [{ niveau: 0, prix: 500000 }, { niveau: 100, prix: 8500000 }] }],
      [{ id: 'X#1', familierNom: 'X', niveau: 100, prix: 0 }, { id: 'u', familierNom: 'X', niveau: 85, prix: 3650000 }], [],
    );
    assert.deepEqual(operations(f, pretes, catalogue.xpNiveaux).map((o) => o.a), [85]);
    const lignes = comparerNiveaux(f, 0, pretes, catalogue.xpNiveaux, new Map(toutes.map((r) => [r.nom, r])));
    const r = rechercheNiveaux(lignes, { 100: { aucun: true, at: new Date().toISOString() } });
    assert.deepEqual(r.connus.map((l) => l.niveau), [85]);
    assert.equal(r.question.niveau, 90);
  });
});
