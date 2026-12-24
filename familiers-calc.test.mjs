// Tests du module de calcul — exécuter avec `node --test familiers-calc.test.mjs`
// (testeur intégré de Node, aucune dépendance à installer).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { planNourriture, operations, prixVenteMinimum, aDecouvrir, coutXp } from './familiers-calc.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const catalogue = JSON.parse(readFileSync(path.join(__dirname, 'data/catalogue-familiers.json'), 'utf8'));

const { xpNiveaux, familiers, ressources: ressourcesBrutes } = catalogue;

// Reprend les règles d'état de l'application : stock inconnu (null), pas indisponible par
// défaut, et seules les ressources avec une XP connue entrent dans un calcul.
function ressourcesDeBase() {
  return ressourcesBrutes
    .filter((r) => r.xp != null)
    .map((r) => ({ ...r, stock: null, indisponible: false }));
}

function kokulte() {
  const f = familiers.find((f) => f.nom === 'Kokulte');
  if (!f) throw new Error("Kokulte introuvable dans le catalogue");
  return f;
}

function indisponible(ressources, nom) {
  return ressources.map((r) => (r.nom === nom ? { ...r, indisponible: true } : r));
}

function avecStock(ressources, nom, stock) {
  return ressources.map((r) => (r.nom === nom ? { ...r, stock } : r));
}

describe('catalogue', () => {
  test('143 familiers et 3551 ressources', () => {
    assert.equal(familiers.length, 143);
    assert.equal(ressourcesBrutes.length, 3551);
  });

  test('aucune ressource sans XP ne peut entrer dans un plan de nourriture', () => {
    const ressources = ressourcesBrutes.map((r) => ({ ...r, stock: null, indisponible: false })); // y compris xp: null
    const besoin = xpNiveaux[100];
    const plan = planNourriture(besoin, ressources);
    for (const ligne of plan.lignes) {
      assert.ok(ligne.ressource.xp > 0, `${ligne.ressource.nom} n'a pas d'XP connue`);
    }
  });
});

describe('Kokulte 0 -> 100 (planNourriture / operations)', () => {
  function operationDe0A100(ressources) {
    const ops = operations(kokulte(), ressources, xpNiveaux);
    const op = ops.find((o) => o.de === 0 && o.a === 100);
    assert.ok(op, "opération 0 -> 100 introuvable");
    return op;
  }

  test('données d\'origine : nourriture 4 574 840, bénéfice net 1 763 155', () => {
    const op = operationDe0A100(ressourcesDeBase());
    assert.equal(op.plan.cout, 4574840);
    assert.equal(Math.round(op.benefice), 1763155);
  });

  test('"Fragment de pépite de Sakaï" indisponible : nourriture 5 134 600, bénéfice 1 203 395', () => {
    const ressources = indisponible(ressourcesDeBase(), 'Fragment de pépite de Sakaï');
    const op = operationDe0A100(ressources);
    assert.equal(op.plan.cout, 5134600);
    assert.equal(Math.round(op.benefice), 1203395);
  });

  test('puis "Lame tranchante" aussi indisponible : nourriture 5 354 600, bénéfice 983 395', () => {
    let ressources = indisponible(ressourcesDeBase(), 'Fragment de pépite de Sakaï');
    ressources = indisponible(ressources, 'Lame tranchante');
    const op = operationDe0A100(ressources);
    assert.equal(op.plan.cout, 5354600);
    assert.equal(Math.round(op.benefice), 983395);
  });

  test('puis "Kromakina Muldo de Génération 2" aussi indisponible : nourriture 5 451 400, bénéfice 886 595', () => {
    let ressources = indisponible(ressourcesDeBase(), 'Fragment de pépite de Sakaï');
    ressources = indisponible(ressources, 'Lame tranchante');
    ressources = indisponible(ressources, 'Kromakina Muldo de Génération 2');
    const op = operationDe0A100(ressources);
    assert.equal(op.plan.cout, 5451400);
    assert.equal(Math.round(op.benefice), 886595);
  });

  test('seulement 95 "Lame tranchante" en stock (à partir des données d\'origine) : nourriture 4 819 600, bénéfice 1 518 395', () => {
    const ressources = avecStock(ressourcesDeBase(), 'Lame tranchante', 95);
    const op = operationDe0A100(ressources);
    assert.equal(op.plan.cout, 4819600);
    assert.equal(Math.round(op.benefice), 1518395);
  });

  test('tout indisponible sauf les croquettes (à partir des données d\'origine) : nourriture 12 596 000, bénéfice -6 258 005', () => {
    const ressources = ressourcesDeBase().map((r) => (r.nom === 'Croquette enrichie' ? r : { ...r, indisponible: true }));
    const op = operationDe0A100(ressources);
    assert.equal(op.plan.cout, 12596000);
    assert.equal(Math.round(op.benefice), -6258005);
  });

  test('prix plancher 6 300 858, prix maximum du familier 2 641 519 (données d\'origine)', () => {
    const op = operationDe0A100(ressourcesDeBase());
    assert.equal(op.prixPlancher, 6300858);
    assert.equal(op.prixMaxFamilier, 2641519);
  });
});

describe('prixVenteMinimum (seuil de repérage, familier gratuit, prix d\'origine)', () => {
  test('niveau 100 : 5 135 025', () => {
    assert.equal(prixVenteMinimum(0, xpNiveaux[100], ressourcesDeBase()), 5135025);
  });

  test('niveau 90 : 2 055 148', () => {
    assert.equal(prixVenteMinimum(0, xpNiveaux[90], ressourcesDeBase()), 2055148);
  });

  test('niveau 80 : 825 683', () => {
    assert.equal(prixVenteMinimum(0, xpNiveaux[80], ressourcesDeBase()), 825683);
  });
});

describe('paliers : une annonce intermédiaire peut devenir la meilleure opération', () => {
  test('annonce 2 889 999 au niveau 70 et 5 399 999 au niveau 90 : la meilleure opération devient 0 -> 90 (bénéfice 1 861 048)', () => {
    const base = kokulte();
    const annonces = base.annonces.map((a) => {
      if (a.niveau === null && a.prix === 2889999) return { ...a, niveau: 70 };
      if (a.niveau === null && a.prix === 5399999) return { ...a, niveau: 90 };
      return a;
    });
    const familierModifie = { ...base, annonces };
    const ops = operations(familierModifie, ressourcesDeBase(), xpNiveaux);
    const meilleure = ops[0];
    assert.equal(meilleure.de, 0);
    assert.equal(meilleure.a, 90);
    assert.equal(Math.round(meilleure.benefice), 1861048);
  });
});

describe('aDecouvrir', () => {
  test('ne propose jamais une ressource déjà cotée ou sans XP suffisante', () => {
    const ressources = ressourcesDeBase();
    const proposees = aDecouvrir(ressources, 100);
    for (const p of proposees) {
      const r = ressources.find((x) => x.nom === p.nom);
      assert.ok(r.xp >= 50);
      assert.ok(!(r.prixLot > 0));
    }
  });

  test('priorise le butin de monstres de haut niveau en quantité raisonnable', () => {
    const ressources = ressourcesDeBase();
    const proposees = aDecouvrir(ressources, 100, 5);
    assert.ok(proposees.length > 0);
    assert.ok(proposees.length <= 5);
  });
});

describe('coutXp', () => {
  test("coût par point d'XP = prix du lot / (taille du lot × XP)", () => {
    const r = { prixLot: 100, lot: 10, xp: 2 };
    assert.equal(coutXp(r), 5);
  });
});
