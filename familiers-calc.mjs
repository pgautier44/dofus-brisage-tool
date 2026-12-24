// Module de calcul pur pour le module "Up de familiers" — aucune dépendance au DOM, au
// stockage ni à Supabase, pour rester testable avec `node --test familiers-calc.test.mjs`
// et réutilisable tel quel depuis familiers.js (ES module, chargé par <script type="module">).
//
// Logique reprise telle quelle depuis la spécification fournie (testée) — seule la syntaxe
// change (export, pas de changement d'algorithme).

export const TAXE = 0.02;            // taxe HDV sur le prix de vente
export const MARGE_MIN = 0.10;       // bénéfice minimum / investissement
export const PART_MAX = 0.25;        // part d'XP maximum confiée à une seule ressource
export const ACHATS_MAX = 100;       // nombre de lots maximum par ressource
export const CROQUETTE = 'Croquette enrichie';

// ressource = { nom, xp, lot, prixLot, stock (null = inconnu), indisponible (bool) }
export const coutXp = (r) => r.prixLot / (r.lot * r.xp);

export function essai(besoin, ressources, { partMin, facteur, croquettes }) {
  const lots = (r) => {
    if (r.stock != null) return Math.floor(r.stock / r.lot);
    if (r.nom === CROQUETTE) return Infinity;
    return Math.min(Math.ceil((besoin * PART_MAX * facteur) / (r.xp * r.lot)), ACHATS_MAX * facteur);
  };
  const dispo = ressources
    .filter((r) => r.xp > 0 && r.prixLot > 0 && r.lot > 0 && !r.indisponible && lots(r) > 0)
    .filter((r) => croquettes || r.nom !== CROQUETTE)
    // évite les ressources qui demandent trop de clics pour trop peu d'XP
    .filter((r) => r.nom === CROQUETTE || ACHATS_MAX * r.lot * r.xp >= besoin * partMin)
    .sort((a, b) => coutXp(a) - coutXp(b));
  const lignes = [];
  let reste = besoin;
  const ajoute = (r, n) => {
    lignes.push({ ressource: r, lots: n, quantite: n * r.lot, cout: n * r.prixLot });
    reste -= Math.floor(n * r.lot * r.xp + 1e-6); // XP arrondie à l'inférieur par repas
  };
  const restants = [...dispo];
  while (reste > 0 && restants.length) {
    const finir = (r) => Math.ceil(reste / (r.xp * r.lot) + 1e-9);
    if (finir(restants[0]) <= lots(restants[0])) {
      // dernière ligne : la façon la moins chère de finir, lots entiers compris
      const fin = restants.filter((r) => finir(r) <= lots(r))
        .sort((a, b) => finir(a) * a.prixLot - finir(b) * b.prixLot)[0];
      ajoute(fin, finir(fin));
      break;
    }
    const r = restants.shift();
    ajoute(r, lots(r));
  }
  return { lignes, cout: lignes.reduce((s, l) => s + l.cout, 0), complet: reste <= 0 };
}

// Du plus confortable au plus permissif ; les croquettes en dernier recours.
export function planNourriture(besoin, ressources) {
  if (besoin <= 0) return { lignes: [], cout: 0, complet: true };
  let plan;
  for (const reglage of [
    { partMin: 0.1, facteur: 1 }, { partMin: 0.03, facteur: 1 }, { partMin: 0.03, facteur: 2 },
    { partMin: 0, facteur: 4 }, { partMin: 0, facteur: 4, croquettes: true },
  ]) {
    plan = essai(besoin, ressources, reglage);
    if (plan.complet) break;
  }
  return plan;
}

// Compare tous les couples « acheter au niveau i, revendre au niveau j ».
export function operations(familier, ressources, xpNiveaux) {
  const annonces = familier.annonces.filter((a) => a.niveau != null && a.prix > 0);
  const resultat = [];
  for (const achat of annonces) {
    for (const cible of annonces) {
      if (cible.niveau <= achat.niveau) continue;
      // un acheteur prendra toujours un familier de niveau supérieur s'il est moins cher
      const vente = Math.min(...annonces.filter((a) => a !== achat && a.niveau >= cible.niveau).map((a) => a.prix)) - 1;
      const besoin = xpNiveaux[cible.niveau] - xpNiveaux[achat.niveau];
      const plan = planNourriture(besoin, ressources);
      if (!plan.complet) continue;
      const net = vente * (1 - TAXE);
      const investi = achat.prix + plan.cout;
      const benefice = net - investi;
      resultat.push({
        de: achat.niveau, a: cible.niveau, prixFamilier: achat.prix, vente, besoin, plan, investi, benefice,
        marge: benefice / investi, rentable: benefice / investi >= MARGE_MIN,
        prixPlancher: Math.ceil(investi / (1 - TAXE)),
        prixMaxFamilier: Math.floor(net / (1 + MARGE_MIN) - plan.cout),
        prixMaxParXp: (net / (1 + MARGE_MIN) - achat.prix) / besoin,
      });
    }
  }
  return resultat.sort((x, y) => y.rentable - x.rentable || y.benefice - x.benefice);
}

// Remplaçants sans prix connu : on montre le prix à ne pas dépasser.
// Les plus prometteurs d'abord : butin de monstres de haut niveau, vendu en quantité.
export function aDecouvrir(ressources, prixMaxParXp, n = 5) {
  const rang = (r) => (r.monstre && r.niveau >= 180 && r.xp >= 50 && r.xp <= 150 ? 0 : r.monstre && r.xp >= 50 ? 1 : 2);
  return ressources
    .filter((r) => r.xp >= 50 && !(r.prixLot > 0) && !r.indisponible)
    .sort((a, b) => rang(a) - rang(b) || b.xp - a.xp)
    .slice(0, n)
    .map((r) => ({ nom: r.nom, xp: r.xp, prixMaxUnite: Math.floor(r.xp * prixMaxParXp) }));
}

// Repérage : à partir de quel prix de vente un familier devient intéressant.
export function prixVenteMinimum(prixAchat, xpNecessaire, ressources) {
  const plan = planNourriture(xpNecessaire, ressources);
  return plan.complet ? Math.ceil(((prixAchat + plan.cout) * (1 + MARGE_MIN)) / (1 - TAXE)) : null;
}

/** Prix maximum d'un lot à afficher à l'écran pour une ressource "à découvrir". */
export function prixMaxLot(prixMaxParXp, xp, lot) {
  return prixMaxParXp * xp * lot;
}
