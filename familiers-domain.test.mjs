import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { operations } from './familiers-calc.mjs';
import { parsePrix, parseCollage, normalizeNom, allEffectiveResources, calcReadyResources, effectiveFamiliers, formatKamas, aVerifier, classement, planAvecAchats, comparerNiveaux, parseAnnonce, sansAnnoncesInutiles, nourritureReutilisable, repas, LOT, choisirPlan, avancement, PRIX_CONFIRMES_MIN, GRATUIT, conseiller, annoncesReelles } from './familiers-domain.mjs';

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
  const catalogue = [{ nom: 'Test', type: 'Os', niveau: 50, monstre: true, xp: 10, lot: 10, prixLot: 100, datePrix: '2026-01-01' }];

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

describe('parseAnnonce', () => {
  test('lit niveau et prix à la française', () => {
    assert.deepEqual(parseAnnonce('83 3,5M'), { niveau: 83, prix: 3500000 });
    assert.deepEqual(parseAnnonce(' 100 8 500 000 '), { niveau: 100, prix: 8500000 });
    assert.deepEqual(parseAnnonce('71 2900000'), { niveau: 71, prix: 2900000 });
  });
  test('refuse une saisie incomplète ou un niveau impossible', () => {
    for (const t of ['', '83', '3500000', '101 5M', '83 abc', '83 -5']) assert.ok(parseAnnonce(t).erreur, t);
  });
});

describe('comparerNiveaux', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
  const toutes = allEffectiveResources(catalogue.ressources, []);
  const pretes = calcReadyResources(toutes);
  const parNom = new Map(toutes.map((r) => [r.nom, r]));
  const familier = (hdv) => ({ nom: 'X', annonces: [{ niveau: 0, prix: 500000 }, ...Object.entries(hdv).map(([n, prix]) => ({ niveau: Number(n), prix }))] });
  const comparer = (hdv, achat) => comparerNiveaux(familier(hdv), 0, pretes, catalogue.xpNiveaux, parNom, achat);

  test('mêmes bénéfices que operations(), à des niveaux quelconques', () => {
    const hdv = { 100: 8500000, 85: 3650000, 83: 3800000, 71: 2900000, 47: 1200000 };
    const ops = operations(sansAnnoncesInutiles(familier(hdv)), pretes, catalogue.xpNiveaux);
    const { lignes } = comparer(hdv);
    assert.deepEqual(lignes.map((l) => l.niveau), [100, 85, 83, 71, 47]);
    for (const l of lignes) {
      const op = ops.find((o) => o.de === 0 && o.a === l.niveau);
      if (l.niveau === 83) { assert.equal(op, undefined); assert.equal(l.benefice, null); continue; }
      assert.ok(Math.abs(op.benefice - l.benefice) < 0.01, `niveau ${l.niveau}`);
      assert.equal(op.rentable, l.rentable);
    }
  });

  test("signale une annonce plus chère qu'un niveau supérieur", () => {
    const { lignes } = comparer({ 85: 3650000, 83: 3800000, 71: 2900000 });
    assert.deepEqual(lignes.map((l) => l.battuPar), [null, 85, null]);
  });

  test('le classement vise le même niveau que la comparaison', () => {
    const f = familier({ 85: 4700000, 83: 5000000, 71: 3900000 });
    const [ligne] = classement([f], pretes, catalogue.xpNiveaux);
    assert.equal(ligne.operation.a, comparer({ 85: 4700000, 83: 5000000, 71: 3900000 }).conseille.niveau);
  });

  test("s'arrêter à prixArret donne le même meilleur niveau que tout saisir", () => {
    let graine = 11;
    const alea = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
    let arrets = 0;
    for (let i = 0; i < 40; i++) {
      const hdv = {};
      let prix = 4000000 + alea() * 6000000;
      for (let n = 100; n > 0; n -= 1 + Math.floor(alea() * 12)) {
        hdv[n] = Math.round(prix * (alea() < 0.2 ? 1.4 : 1));
        prix *= 0.6 + 0.4 * alea();
      }
      const saisi = {};
      let r;
      for (const n of Object.keys(hdv).map(Number).sort((a, b) => b - a)) {
        saisi[n] = hdv[n];
        r = comparer(saisi);
        if (r.termine) { arrets += 1; break; }
      }
      const tout = comparer(hdv);
      if (tout.meilleur.benefice > 0) assert.ok(Math.abs(r.meilleur.benefice - tout.meilleur.benefice) < 0.01);
      else assert.ok(r.meilleur.benefice <= 0);
    }
    assert.ok(arrets > 20);
  });

  test('ne compte que les ressources déjà achetées réellement données', () => {
    const cher = 'Lame tranchante';
    const P = 'Minuscule Potion de perte de Sérénité';
    const rs = allEffectiveResources(catalogue.ressources, [{ id: cher, prixLot: 5000000 }, { id: P, prixLot: 5300 }]);
    const { lignes } = comparerNiveaux(familier({ 85: 3650000, 71: 2800000 }), 0, calcReadyResources(rs), catalogue.xpNiveaux,
      new Map(rs.map((r) => [r.nom, r])), { acquisPartiel: { [cher]: 92, [P]: 1000 } });
    const l71 = lignes.find((l) => l.niveau === 71);
    assert.equal(l71.nourriture, 716 * 530);
    assert.ok(l71.rentable);
  });

  test("respecte le niveau d'achat choisi, et signale le meilleur", () => {
    const f = { nom: 'X', annonces: [{ niveau: 0, prix: 1300000 }, { niveau: 59, prix: 1000000 }, { niveau: 95, prix: 7000000 }] };
    const [auto] = classement([f], pretes, catalogue.xpNiveaux);
    assert.equal(auto.operation.de, 59);
    const [choisi] = classement([{ ...f, niveauAchatChoisi: 0 }], pretes, catalogue.xpNiveaux);
    assert.equal(choisi.operation.de, 0);
    assert.equal(choisi.auMieux.de, 59);
    const [disparu] = classement([{ ...f, niveauAchatChoisi: 12 }], pretes, catalogue.xpNiveaux);
    assert.equal(disparu.operation.de, 59);
  });

  test("un prix d'achat absurde laisse le familier dans le classement, pour pouvoir le corriger", () => {
    const f = { nom: 'X', annonces: [{ niveau: 0, prix: 49000000 }, { niveau: 85, prix: 3650000 }] };
    const [ligne] = classement([f], pretes, catalogue.xpNiveaux);
    assert.ok(ligne.operation.benefice < -40000000);
  });

  test('un prix mis à 0 (plus en vente) retire le niveau', () => {
    const [f] = effectiveFamiliers(
      [{ nom: 'X', annonces: [{ niveau: 0, prix: 500000 }, { niveau: 100, prix: 8500000 }] }],
      [{ id: 'X#1', familierNom: 'X', niveau: 100, prix: 0 }, { id: 'u', familierNom: 'X', niveau: 85, prix: 3650000 }], [],
    );
    assert.deepEqual(operations(f, pretes, catalogue.xpNiveaux).map((o) => o.a), [85]);
    assert.deepEqual(comparerNiveaux(f, 0, pretes, catalogue.xpNiveaux, parNom).lignes.map((l) => l.niveau), [85]);
  });
});

describe('nourritureReutilisable', () => {
  test('additionne cases cochées et achats partiels, sans les opérations finies ou déjà nourries', () => {
    const achetee = { P: { lots: 100, quantite: 1000, cout: 1 } };
    const achats = [
      { id: 'a', familierNom: 'Tatouf', acquisPartiel: { S: 300, P: 5, Z: 0 }, nourritureAchetee: achetee },
      { id: 'b', familierNom: 'Bouftor', acquisPartiel: { S: 1 } },
      { id: 'c', familierNom: 'C', statut: 'termine', nourritureAchetee: achetee },
      { id: 'd', familierNom: 'D', nourriFait: true, nourritureAchetee: achetee },
      { id: 'e', familierNom: 'E' },
    ];
    assert.deepEqual(nourritureReutilisable(achats, 'b'), [{ achatId: 'a', familierNom: 'Tatouf', ressources: { S: 300, P: 1005 } }]);
  });
});

describe('repas', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
  const X = catalogue.xpNiveaux;
  const S = 'Fragment de pépite de Sakaï';
  const P = 'Minuscule Potion de perte de Sérénité';
  const parNom = new Map(allEffectiveResources(catalogue.ressources, [
    { id: S, prixLot: 23000 }, { id: P, prixLot: 5300 },
  ]).map((r) => [r.nom, r]));

  test('atteint exactement chaque niveau, sans une unité de trop', () => {
    for (let cible = 1; cible <= 83; cible++) {
      const { lignes, manque } = repas(0, cible, { [S]: 300, [P]: 1000 }, parNom, X);
      assert.equal(manque, 0);
      assert.ok(lignes.at(-1).niveau >= cible);
      const xp = lignes.reduce((t, l) => t + Math.floor(l.quantite * parNom.get(l.nom).xp + 1e-6), 0);
      assert.ok(xp - X[cible] < parNom.get(lignes.at(-1).nom).xp, `niveau ${cible}`);
    }
  });

  test("donne l'XP la moins chère d'abord et signale ce qui manque", () => {
    const r = repas(0, 85, { [S]: 300, [P]: 1000 }, parNom, X);
    assert.deepEqual(r.lignes.map((l) => [l.nom, l.quantite]), [[P, 1000], [S, 300]]);
    assert.equal(r.manque, X[85] - 18230 - 22451);
  });

  test('le surplus redevient disponible pour un autre familier', () => {
    const achats = [{ id: 'a', familierNom: 'A', nourriFait: true, statut: 'termine', acquisPartiel: { [S]: 300, [P]: 1000 }, nourritureDonnee: { [P]: 700 } }];
    assert.deepEqual(nourritureReutilisable(achats, 'b')[0].ressources, { [S]: 300, [P]: 300 });
  });
});

describe('lots de 10 partout', () => {
  const cat = [1, 10, 100, null].map((lot, i) => ({ nom: `R${i}`, xp: 50, lot, prixLot: lot && 300 * lot }));

  test('convertit les prix du catalogue, quel que soit leur lot', () => {
    const res = allEffectiveResources(cat, []);
    assert.deepEqual(res.map((r) => [r.lot, r.prixLot]), [[10, 3000], [10, 3000], [10, 3000], [10, null]]);
  });

  test('garde le sens des prix saisis avant (lot du catalogue) et après (lot de 10)', () => {
    const res = allEffectiveResources(cat, [{ id: 'R0', prixLot: 295 }, { id: 'R2', prixLot: 4000, lot: LOT }, { id: 'R3', prixLot: 700, lot: LOT }]);
    assert.deepEqual([res[0], res[2], res[3]].map((r) => r.prixLot), [2950, 4000, 700]);
    assert.equal(calcReadyResources(res).length, 4);
  });
});

describe('choisirPlan', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));

  /** Un joueur saisit les prix demandés un par un, tous plus chers que l'estimation. */
  const jouer = (besoin, benefice, graine) => {
    const alea = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
    const overrides = [];
    for (let saisies = 0; ; saisies++) {
      const ressources = calcReadyResources(allEffectiveResources(catalogue.ressources, overrides));
      const resByNom = new Map(ressources.map((r) => [r.nom, r]));
      const res = choisirPlan({ besoin, ressources, achetes: {}, resByNom, benefice });
      const [r] = res.candidats;
      if (!r) return { saisies, ...res };
      overrides.push({ id: r.nom, lot: LOT, prixLot: Math.round(r.prixLot * (1.2 + 0.8 * alea())), confirmedAt: new Date().toISOString() });
      assert.ok(saisies < 70);
    }
  };

  test("s'arrête vite même si tous les vrais prix sont plus chers que prévu", () => {
    for (let graine = 1; graine <= 20; graine++) {
      const r = jouer(11690, 1500000, graine);
      assert.ok(r.arrete);
      assert.ok(r.saisies >= PRIX_CONFIRMES_MIN && r.saisies <= PRIX_CONFIRMES_MIN + 3, `${r.saisies} saisies`);
      assert.ok(r.plan.complet);
      assert.ok(r.gainMax <= 150000);
    }
  });

  test('achète plus des ressources bon marché plutôt que quelques unités hors de prix', () => {
    const r = (nom, prixLot) => ({ nom, xp: 15, lot: 10, prixLot, stock: null, indisponible: false, confirmed: true });
    const ressources = [r('A', 4000), r('B', 5000), r('C', 6000), { ...r('Cher', 47500), xp: 100 }, { ...r('Pire', 90000), xp: 100 }];
    const resByNom = new Map(ressources.map((x) => [x.nom, x]));
    const args = { besoin: 11690, ressources, resByNom, benefice: 1500000 };
    const { plan } = choisirPlan({ ...args, achetes: {} });
    assert.ok(plan.complet);
    assert.ok(!plan.lignes.some((l) => ['Cher', 'Pire'].includes(l.ressource.nom)));
    const [l] = plan.lignes;
    const apres = choisirPlan({ ...args, achetes: { [l.ressource.nom]: { lots: l.lots, quantite: l.quantite, cout: l.cout } } });
    assert.deepEqual(apres.plan.lignes.map((x) => [x.ressource.nom, x.quantite]), plan.lignes.map((x) => [x.ressource.nom, x.quantite]));
  });

  test("compare 10 prix, propose ceux qui manquent d'un coup, puis se débloque", () => {
    const r = (i, confirmed) => ({ nom: `R${i}`, xp: 20, lot: 10, prixLot: 4000 + i * 100, stock: null, indisponible: false, confirmed });
    const avec = (n) => {
      const ressources = Array.from({ length: 15 }, (_, i) => r(i, i < n));
      return choisirPlan({ besoin: 10000, ressources, achetes: {}, resByNom: new Map(ressources.map((x) => [x.nom, x])), benefice: 1000000 });
    };
    assert.deepEqual(avec(6).candidats.map((x) => x.nom), ['R6', 'R7', 'R8', 'R9']);
    assert.equal(avec(6).arrete, false);
    assert.ok(avec(6).plan.lignes.every((l) => l.ressource.confirmed));
    assert.equal(avec(10).arrete, true);
    assert.deepEqual(avec(10).candidats, []);
    const debut = avec(0);
    assert.equal(debut.candidats.length, 10);
    assert.ok(debut.plan.lignes.every((l) => debut.candidats.some((c) => c.nom === l.ressource.nom)));
  });

  test('rien à demander quand toute la nourriture est déjà là', () => {
    assert.equal(choisirPlan({ besoin: 0, ressources: [], achetes: {}, resByNom: new Map(), benefice: 0 }).arrete, true);
  });

  test('obéit au choix du joueur', () => {
    const r = (nom, prixLot, confirmed) => ({ nom, xp: 100, lot: 10, prixLot, stock: null, indisponible: false, confirmed });
    const ressources = [r('A', 5000, true), r('B', 1000, false), r('C', 1000, false), r('D', 1000, false), r('E', 1000, false)];
    const args = { besoin: 50000, ressources, achetes: {}, resByNom: new Map(ressources.map((x) => [x.nom, x])), benefice: 1000000 };
    assert.equal(choisirPlan(args).arrete, false);
    const stop = choisirPlan({ ...args, chercher: false });
    assert.deepEqual(stop.plan.lignes.map((l) => l.ressource.nom), ['A']);
    assert.equal(stop.gainMax, 199000);
    assert.equal(choisirPlan({ ...args, ressources: ressources.slice(1), chercher: false }).arrete, false);
  });
});

describe('avancement', () => {
  const l = (nom, quantite, cout, achetee) => ({ ressource: { nom, xp: 10 }, quantite, cout, achetee });
  const resByNom = new Map([['A', { confirmed: true }], ['B', { confirmed: true }], ['C', { confirmed: false }]]);

  test('sépare possédé, confirmé et à vérifier', () => {
    assert.deepEqual(avancement(1000, 300, [l('A', 20, 5, true), l('B', 30, 70, false), l('C', 20, 40, false)], resByNom),
      { possede: 500, confirme: 300, manque: 500, resteAPayer: 110, prixAVerifier: 1 });
  });

  test('ne dépasse jamais le besoin', () => {
    const r = avancement(1000, 5000, [], resByNom);
    assert.deepEqual([r.possede, r.manque, r.resteAPayer], [1000, 0, 0]);
  });
});

describe('familier gagné', () => {
  test('entre dans le classement sans coût d\'achat, même sans prix dans le catalogue', () => {
    const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
    const pretes = calcReadyResources(allEffectiveResources(catalogue.ressources, []));
    const nomoon = catalogue.familiers.filter((f) => f.nom === 'Nomoon');
    assert.deepEqual(classement(effectiveFamiliers(nomoon, [], []), pretes, catalogue.xpNiveaux), []);
    const familiers = effectiveFamiliers(nomoon, [
      { id: 'a', familierNom: 'Nomoon', niveau: 20, prix: GRATUIT }, { id: 'b', familierNom: 'Nomoon', niveau: 80, prix: 3000000 },
    ], [{ id: 'Nomoon', niveauAchatChoisi: 20 }]);
    const [ligne] = classement(familiers, pretes, catalogue.xpNiveaux);
    assert.deepEqual([ligne.operation.de, ligne.operation.a], [20, 80]);
    assert.equal(ligne.operation.investi, ligne.operation.plan.cout + GRATUIT);
  });
});

describe('conseiller', () => {
  const o = (niveau, familier, nourriture, benefice) => ({ niveau, investi: familier + nourriture, benefice, rentable: benefice / (familier + nourriture) >= 0.1 });

  test('Nomoon : le 80, pas le 100 qui bloque 4,3 millions de plus', () => {
    const options = [[100, 5200660, 2245378], [90, 2103400, 836598], [80, 854770, 811228], [72, 408100, 257318], [69, 308790, 279208], [60, 132390, 259608], [51, 55830, 167608], [40, 18320, 128678], [39, 18320, 69878], [29, 8720, 69678]];
    assert.equal(conseiller(options.map(([n, c, b]) => o(n, 1, c, b))).niveau, 80);
  });

  test('Bouftor : 71, et Kokulte : 91', () => {
    const bouftor = [[85, 1564520, 1522479], [84, 1395120, 1054879], [71, 379480, 1874519], [34, 9540, 480459]];
    assert.equal(conseiller(bouftor.map(([n, c, b]) => o(n, 490000, c, b))).niveau, 71);
    const kokulte = [[100, 7193000, -809961], [95, 3556000, 1848999], [91, 2227646, 1511353], [87, 1492418, 972581], [80, 727144, 601055], [77, 523610, 667389], [67, 109268, 535871]];
    assert.equal(conseiller(kokulte.map(([n, c, b]) => o(n, 1455000, c, b))).niveau, 91);
  });

  test('se méfie des prix du catalogue jamais vérifiés', () => {
    const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
    const annonces = [[0, GRATUIT], [60, 400000], [69, 600000], [72, 679000], [80, 1700000], [90, 3000000], [100, 7598000]].map(([niveau, prix]) => ({ niveau, prix }));
    const conseil = (overrides) => {
      const toutes = allEffectiveResources(catalogue.ressources, overrides);
      return comparerNiveaux({ annonces }, 0, calcReadyResources(toutes), catalogue.xpNiveaux, new Map(toutes.map((r) => [r.nom, r]))).conseille;
    };
    assert.equal(conseil([]).niveau, 80);
    const verifies = catalogue.ressources.filter((r) => r.prixLot > 0).map((r) => ({ id: r.nom, confirmedAt: '2026-12-01T00:00:00Z' }));
    assert.equal(conseil(verifies).niveau, 100);
    assert.equal(conseil(verifies).surcout, 0);
    const [ligne] = classement([{ nom: 'Nomoon', annonces, niveauAchatChoisi: 0 }], calcReadyResources(allEffectiveResources(catalogue.ressources, [])), catalogue.xpNiveaux);
    assert.deepEqual([ligne.operation.de, ligne.operation.a, ligne.auMieux.de], [0, 80, 0]);
  });

  test('rien à conseiller si rien n\'est rentable', () => {
    assert.equal(conseiller([o(100, 1000000, 1000000, 50000), o(80, 1000000, 500000, -10)]), null);
  });
});

describe('incertain', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
  const pretes = calcReadyResources(allEffectiveResources(catalogue.ressources, []));
  const ligne = (annonces) => classement([{ nom: 'X', prixMoyen: 1000000, annonces }], pretes, catalogue.xpNiveaux)[0];

  test('un prix niveau 100 douteux ne compte que si on vise le niveau 100', () => {
    const base = [{ niveau: 0, prix: GRATUIT }, { niveau: 100, prix: 7598000 }];
    assert.equal(ligne(base).incertain, true);
    const avec80 = ligne([...base, { niveau: 80, prix: 1700000 }]);
    assert.equal(avec80.operation.a, 80);
    assert.equal(avec80.incertain, false);
  });
});

describe('viser plus haut que l\'HDV', () => {
  const catalogue = JSON.parse(readFileSync(new URL('./data/catalogue-familiers.json', import.meta.url)));
  const toutes = allEffectiveResources(catalogue.ressources, []);
  const pretes = calcReadyResources(toutes);
  const parNom = new Map(toutes.map((r) => [r.nom, r]));
  const hdv = [[0, GRATUIT], [51, 650000], [54, 780000], [55, 799000], [62, 1000000]].map(([niveau, prix]) => ({ niveau, prix }));
  const avec = (...miens) => ({ nom: 'X', annonces: [...hdv, ...miens.map(([niveau, prix]) => ({ niveau, prix, monPrix: true }))] });
  const comparer = (f) => comparerNiveaux(f, 0, pretes, catalogue.xpNiveaux, parNom);

  test('donne le prix à partir duquel chaque niveau vaut le coup', () => {
    const { auDessus, conseille } = comparer(avec());
    assert.equal(conseille.niveau, 62);
    const [n70, n80, n100] = [70, 80, 100].map((n) => auDessus(n).prixMini);
    assert.ok(1000000 < n70 && n70 < n80 && n80 < n100);
    const l80 = comparer(avec([80, n80])).lignes.find((l) => l.niveau === 80);
    assert.ok(l80.benefice > conseille.benefice);
  });

  test('un prix fixé par le joueur ne change ni le conseil, ni le classement, ni les vraies annonces', () => {
    const f = avec([80, 900000], [100, 50000000]);
    const r = comparer(f);
    assert.equal(r.conseille.niveau, 62);
    assert.equal(r.meilleur.niveau, 62);
    assert.equal(r.lignes.find((l) => l.niveau === 62).battuPar, null);
    assert.deepEqual(r.lignes.filter((l) => l.monPrix).map((l) => l.niveau), [100, 80]);
    assert.equal(classement([f], pretes, catalogue.xpNiveaux)[0].operation.a, 62);
  });

  test("l'opération visée utilise le prix fixé", () => {
    const f = annoncesReelles(avec([80, 2500000], [90, 1]), 80);
    const op = operations(f, pretes, catalogue.xpNiveaux).find((o) => o.de === 0 && o.a === 80);
    assert.equal(op.vente, 2499999);
  });
});
