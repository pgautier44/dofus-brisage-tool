// Logique "métier" entre le catalogue (lecture seule) et les overrides utilisateur
// (familiers-storage.mjs) : fusion, parsing de prix/collage, repérage, classement.
// S'appuie sur familiers-calc.mjs pour tout calcul de rentabilité.
import { operations, planNourriture, prixVenteMinimum, coutXp, TAXE, MARGE_MIN } from './familiers-calc.mjs?v=20270102c';

export const EXPIRY_MS = 24 * 60 * 60 * 1000; // confirmation / indisponible / stock : 24h
export const STALE_PRICE_MS = 3 * 24 * 60 * 60 * 1000; // prix de familier "à revérifier" après 3 jours
export const SALE_STALE_MS = 7 * 24 * 60 * 60 * 1000; // vente non conclue après 7 jours

function isFresh(iso, maxAgeMs, now) {
  if (!iso) return false;
  return now - new Date(iso).getTime() < maxAgeMs;
}

export function normalizeNom(str) {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Parse un prix saisi à la française : "5 300 000", "5.300.000", "5,3M", "5M3", "300k".
 * Renvoie { valeur } ou { erreur }.
 */
export function parsePrix(str) {
  if (str === null || str === undefined) return { erreur: 'Prix vide' };
  let s = String(str).trim();
  if (s === '') return { erreur: 'Prix vide' };
  const negatif = /^-/.test(s);
  s = s.replace(/^-/, '');

  // "5M3" (5 millions 3 cent-mille) ou "5k3" -> 5.3M / 5.3k
  let m = s.match(/^(\d+)([kKmM])(\d+)$/);
  if (m) {
    const [, entier, unite, decimales] = m;
    const base = Number(`${entier}.${decimales}`);
    s = `${base}${unite}`;
  }

  m = s.match(/^([\d.,\s]+)\s*([kKmM])$/);
  let valeur;
  if (m) {
    const nombre = Number(m[1].replace(/\s/g, '').replace(',', '.').replace(/\.(?=.*\.)/g, ''));
    if (Number.isNaN(nombre)) return { erreur: `Prix illisible : "${str}"` };
    valeur = nombre * (m[2].toLowerCase() === 'k' ? 1000 : 1000000);
  } else {
    // "5 300 000" (espaces), "5.300.000" (points milliers), "5300000" (brut) : on retire
    // tout séparateur de milliers (espace, point ou virgule SAUF s'il n'y en a qu'un et que
    // ce qui suit a 1 ou 2 chiffres, auquel cas c'est une décimale qu'on arrondit).
    const decimaleUnique = s.match(/^(\d+)[.,](\d{1,2})$/);
    if (decimaleUnique && !s.match(/[.,].*[.,]/)) {
      valeur = Number(decimaleUnique[1]);
    } else {
      const nettoye = s.replace(/[\s.,]/g, '');
      if (!/^\d+$/.test(nettoye)) return { erreur: `Prix illisible : "${str}"` };
      valeur = Number(nettoye);
    }
  }

  if (Number.isNaN(valeur)) return { erreur: `Prix illisible : "${str}"` };
  if (negatif || valeur < 0) return { erreur: 'Le prix ne peut pas être négatif' };
  return { valeur: Math.round(valeur) };
}

export function formatKamas(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Math.round(n).toLocaleString('fr-FR');
}

// ---------- Ressources : fusion catalogue + overrides ----------

function overrideByNom(overrides) {
  const m = new Map();
  overrides.forEach((o) => m.set(o.id, o));
  return m;
}

/** Tous les prix se saisissent et s'affichent pour cette quantité, quelle que soit celle du catalogue. */
export const LOT = 10;

/** Toutes les ressources (y compris sans XP connue), overrides appliqués, pour la page
 *  Ressources (recherche/édition). */
export function allEffectiveResources(catalogueRessources, overrides, now = Date.now()) {
  const byNom = overrideByNom(overrides);
  return catalogueRessources.map((r) => {
    const o = byNom.get(r.nom);
    const prixSource = o?.prixLot ?? r.prixLot ?? null;
    const lotSource = o?.lot ?? r.lot ?? LOT;
    const lot = LOT;
    const prixLot = prixSource == null ? null : Math.round((prixSource * LOT) / lotSource);
    const xp = o?.xp ?? r.xp ?? null;
    const datePrix = o?.datePrix ?? r.datePrix ?? null;
    const confirmedAt = o?.confirmedAt ?? null;
    const stock = o && isFresh(o.stockAt, EXPIRY_MS, now) ? o.stock : null;
    const indisponible = !!(o && isFresh(o.indisponibleAt, EXPIRY_MS, now) && o.indisponible);
    return {
      nom: r.nom, type: r.type, niveau: r.niveau, monstre: r.monstre,
      xp, lot, prixLot, datePrix, stock, indisponible,
      confirmed: isFresh(confirmedAt, EXPIRY_MS, now),
      dejaVerifie: confirmedAt != null,
      needsReconfirm: prixLot != null && !isFresh(confirmedAt, EXPIRY_MS, now),
      coutXp: xp > 0 && lot > 0 && prixLot > 0 ? coutXp({ prixLot, lot, xp }) : null,
    };
  });
}

/** Sous-ensemble utilisable par familiers-calc.mjs (XP connue). */
export function calcReadyResources(allResources) {
  return allResources.filter((r) => r.xp > 0 && r.lot > 0);
}

// ---------- Familiers : fusion catalogue + overrides ----------

/** Sans les prix que le joueur compte fixer lui-même (monPrix), qui ne sont pas des annonces de l'HDV ;
 *  celui du niveau `saufNiveau`, s'il est visé, est gardé. */
export function annoncesReelles(familier, saufNiveau = null) {
  return { ...familier, annonces: familier.annonces.filter((a) => !a.monPrix || a.niveau === saufNiveau) };
}

/** Annonces effectives d'un familier : celles du catalogue (id stable `${nom}#${index}`)
 *  avec d'éventuelles corrections (ex: remplir un niveau null), plus celles ajoutées par
 *  l'utilisateur. */
export function effectiveAnnonces(familier, annonceOverrides) {
  const overridesById = overrideByNom(annonceOverrides.filter((a) => a.familierNom === familier.nom));
  const base = familier.annonces.map((a, idx) => {
    const id = `${familier.nom}#${idx}`;
    const o = overridesById.get(id);
    overridesById.delete(id);
    return { id, niveau: o?.niveau ?? a.niveau, prix: o?.prix ?? a.prix, monPrix: !!o?.monPrix, source: o ? 'modifiee' : 'catalogue' };
  });
  const ajoutees = [...overridesById.values()].map((o) => ({ id: o.id, niveau: o.niveau, prix: o.prix, monPrix: !!o.monPrix, source: 'manuel' }));
  return [...base, ...ajoutees];
}

export function effectiveFamiliers(catalogueFamiliers, annonceOverrides, familierMeta) {
  const metaByNom = overrideByNom(familierMeta);
  return catalogueFamiliers.map((f) => {
    const meta = metaByNom.get(f.nom);
    return {
      ...f,
      prixMoyen: meta?.prixMoyen ?? f.prixMoyen ?? null,
      releveLe: meta?.releveLeAt ?? f.releveLe ?? null,
      favori: !!meta?.favori,
      niveauAchatChoisi: meta?.niveauAchatChoisi ?? null,
      annonces: effectiveAnnonces(f, annonceOverrides),
    };
  });
}

// ---------- Repérage ----------

/** Seuil "prometteur" : prixVenteMinimum avec un familier gratuit, niveau 100. */
export function seuilRepérageNiveau100(ressources, xpNiveaux) {
  return prixVenteMinimum(0, xpNiveaux[100], ressources);
}

export function statutRepérage(familier, seuil) {
  if (familier.prixMoyen == null) return 'inconnu';
  if (seuil == null) return 'indetermine';
  return familier.prixMoyen >= seuil ? 'a_verifier' : 'peu_prometteur';
}

/** Familiers triés priorité 1 -> 2 -> 3, sans prix moyen. */
export function aRenseigner(familiers) {
  return familiers
    .filter((f) => f.prixMoyen == null)
    .sort((a, b) => a.priorite - b.priorite || a.nom.localeCompare(b.nom, 'fr'));
}

/** true si le familier a au moins deux annonces à des niveaux différents (de quoi
 *  calculer au moins une opération achat/vente — pas forcément niveau 0 et 100 : il n'y a
 *  pas toujours un exemplaire en vente exactement au niveau 0 sur l'HDV). */
function aAssezDePrix(familier) {
  const niveaux = new Set(familier.annonces.filter((a) => a.niveau != null && a.prix > 0).map((a) => a.niveau));
  return niveaux.size >= 2;
}

/** Familiers "à vérifier" (au-dessus du seuil), prix moyen décroissant, sans encore assez
 *  d'annonces à niveaux différents pour entrer dans le classement. */
export function aVerifier(familiers, seuil) {
  return familiers
    .filter((f) => statutRepérage(f, seuil) === 'a_verifier')
    .filter((f) => !aAssezDePrix(f))
    .sort((a, b) => (b.prixMoyen ?? 0) - (a.prixMoyen ?? 0));
}

/** Parse un collage multi-lignes "Nom Prix" (prix = dernier nombre-like de la ligne). */
export function parseCollage(texte, familiersConnus) {
  const index = new Map(familiersConnus.map((f) => [normalizeNom(f.nom), f]));
  const lignes = texte.split('\n').map((l) => l.trim()).filter(Boolean);
  const reconnues = [];
  const nonReconnues = [];
  for (const ligne of lignes) {
    const m = ligne.match(/^(.*?)[\s:]+([\d][\d\s.,]*[\d](?:[kKmM]\d*)?|[\d]+[kKmM]?)$/);
    if (!m) { nonReconnues.push(ligne); continue; }
    const [, nomBrut, prixBrut] = m;
    const familier = index.get(normalizeNom(nomBrut));
    const { valeur, erreur } = parsePrix(prixBrut);
    if (!familier || erreur) { nonReconnues.push(ligne); continue; }
    reconnues.push({ familier, prix: valeur, ligne });
  }
  return { reconnues, nonReconnues };
}

// ---------- Classement ----------

export const RENDEMENT_MIN = 0.40; // gain minimum par kama avancé en plus pour conseiller de monter plus haut

export const MARGE_PRIX_CATALOGUE = 0.30; // les prix du catalogue jamais vérifiés sont souvent trop bas

/** Dépassement probable du coût d'un plan, pour sa part basée sur des prix jamais vérifiés. */
export function surcoutProbable(plan) {
  return plan.lignes.filter((l) => !l.ressource.dejaVerifie).reduce((t, l) => t + l.cout, 0) * MARGE_PRIX_CATALOGUE;
}

/** Niveau conseillé : on part du moins cher à financer, et on ne monte plus haut que si chaque kama
 *  avancé en plus rapporte assez. Évite de bloquer des millions pour un petit gain supplémentaire. */
export function conseiller(options) {
  const investi = (o) => o.investi + (o.surcout || 0);
  const benefice = (o) => o.benefice - (o.surcout || 0);
  return options.filter((o) => o.benefice != null && o.rentable)
    .sort((a, b) => investi(a) - investi(b) || benefice(b) - benefice(a))
    .reduce((choix, o) => {
      if (!choix) return o;
      const gain = benefice(o) - benefice(choix);
      return gain > 0 && gain >= RENDEMENT_MIN * (investi(o) - investi(choix)) ? o : choix;
    }, null);
}

/** Retire les annonces au moins aussi chères qu'un niveau supérieur : personne n'achète un 83
 *  quand un 85 coûte le même prix ou moins, donc elles n'indiquent pas un prix de vente. Le niveau le plus bas est toujours gardé :
 *  il ne sert qu'à l'achat, et sans lui un prix mal tapé ferait disparaître le familier. */
export function sansAnnoncesInutiles(familier) {
  const plusBas = Math.min(...familier.annonces.filter((a) => a.niveau != null && a.prix > 0).map((a) => a.niveau));
  const annonces = familier.annonces.filter((a) => a.niveau == null || a.niveau === plusBas
    || !familier.annonces.some((b) => b.niveau > a.niveau && b.prix > 0 && b.prix <= a.prix));
  return { ...familier, annonces };
}

export function classement(familiers, ressources, xpNiveaux, now = Date.now()) {
  const lignes = [];
  for (const familier of familiers) {
    // Toutes les opérations (pas seulement celles qui achètent au niveau 0) : il n'y a pas
    // toujours un exemplaire en vente exactement au niveau 0 sur l'HDV.
    const ops = operations(sansAnnoncesInutiles(annoncesReelles(familier)), ressources, xpNiveaux).map((o) => ({ ...o, surcout: surcoutProbable(o.plan) }));
    ops.sort((a, b) => b.benefice - a.benefice);
    const parAchat = [...new Set(ops.map((o) => o.de))].map((de) => {
      const depuis = ops.filter((o) => o.de === de);
      return conseiller(depuis) || depuis[0];
    }).sort((a, b) => b.benefice - a.benefice);
    const auMieux = conseiller(parAchat) || parAchat[0];
    if (!auMieux) continue;
    const best = parAchat.find((o) => o.de === familier.niveauAchatChoisi) || auMieux;
    const prix100 = familier.annonces.find((a) => a.niveau === 100)?.prix ?? null;
    const incertain = best.a === 100 && familier.prixMoyen != null && prix100 != null && prix100 > familier.prixMoyen * 1.2;
    const dateRef = familier.annonces.find((a) => a.niveau === 100)?.dateObtenue || familier.releveLe;
    lignes.push({
      familier, operation: best, auMieux,
      incertain,
      aRevérifier: dateRef ? !isFresh(dateRef, STALE_PRICE_MS, now) : false,
    });
  }
  return lignes.sort((x, y) => {
    if (x.incertain !== y.incertain) return x.incertain ? 1 : -1;
    return y.operation.benefice - x.operation.benefice;
  });
}

/** Meilleur "coup court" (marge meilleure ET gain >= 200 000) à côté du plus gros gain. */
export function coupCourt(ops, meilleur) {
  return ops.find((o) => o !== meilleur && o.benefice >= 200000 && o.marge > meilleur.marge) || null;
}

export function enAttenteDeNiveau(familier) {
  return familier.annonces.filter((a) => a.niveau === null);
}

/**
 * Plan de nourriture tenant compte des lignes déjà achetées (figées : nom -> { lots, quantite, cout }).
 * Tant que le plan contient toujours ces lignes à l'identique, il est gardé tel quel, sinon chaque
 * case cochée ferait bouger les autres quantités. S'il a changé, seul le reste est recalculé.
 */
export function planAvecAchats(besoin, ressources, achetes, resByNom) {
  const noms = Object.keys(achetes).filter((nom) => resByNom.has(nom));
  const plan = planNourriture(besoin, ressources);
  const parNom = new Map(plan.lignes.map((l) => [l.ressource.nom, l]));
  if (noms.every((nom) => parNom.get(nom)?.quantite === achetes[nom].quantite)) {
    const lignes = plan.lignes.map((l) => {
      const achat = noms.includes(l.ressource.nom) ? achetes[l.ressource.nom] : null;
      return achat ? { ...l, ...achat, achetee: true } : { ...l, achetee: false };
    });
    return { ...plan, lignes, cout: lignes.reduce((s, l) => s + l.cout, 0) };
  }
  const figees = noms.map((nom) => ({ ressource: resByNom.get(nom), ...achetes[nom], achetee: true }));
  const xpAcquise = figees.reduce((s, l) => s + Math.floor(l.quantite * l.ressource.xp + 1e-6), 0);
  const reste = planNourriture(besoin - xpAcquise, ressources.filter((r) => !noms.includes(r.nom)));
  const lignes = [...figees, ...reste.lignes.map((l) => ({ ...l, achetee: false }))];
  return { lignes, cout: lignes.reduce((s, l) => s + l.cout, 0), complet: reste.complet };
}

/** Prix enregistré pour un familier gagné : le calcul ignore les prix à 0, qui veulent dire "plus en vente". */
export const GRATUIT = 1;

/** Lit une annonce saisie d'un trait : "83 3,5M" -> { niveau: 83, prix: 3500000 }. */
export function parseAnnonce(texte) {
  const m = String(texte || '').trim().match(/^(\d{1,3})\s+(.+)$/);
  if (!m) return { erreur: 'Tape le niveau, un espace, puis le prix. Exemple : 83 3,5M' };
  const niveau = Number(m[1]);
  if (niveau > 100) return { erreur: 'Le niveau doit être entre 0 et 100.' };
  const { valeur, erreur } = parsePrix(m[2]);
  return erreur ? { erreur } : { niveau, prix: valeur };
}

/**
 * Compare les niveaux de revente en vente à l'HDV, depuis le niveau `de`. Les ressources
 * déjà achetées servent d'abord, et seules celles réellement données sont comptées : le surplus
 * reste utilisable pour un autre familier.
 * auDessus(niveau) : coût et prix de vente à partir duquel monter plus haut que l'HDV vaut le coup.
 * prixArret : sous ce prix, même avec une nourriture gratuite, aucune annonce ne peut faire mieux.
 */
export function comparerNiveaux(familier, de, ressources, xpNiveaux, resByNom, achat = {}) {
  const annonces = familier.annonces.filter((a) => a.niveau != null && a.prix > 0);
  const reelles = annonces.filter((a) => !a.monPrix);
  const auDepart = reelles.filter((a) => a.niveau === de).map((a) => a.prix);
  if (!auDepart.length) return { lignes: [], meilleur: null, prixArret: null, termine: false };
  const prixFamilier = Math.min(...auDepart);
  const disponibles = totalAchete(achat);
  const valeur = ({ nom, quantite }) => {
    const r = resByNom.get(nom);
    return r.prixLot > 0 && r.lot > 0 ? (quantite * r.prixLot) / r.lot : 0;
  };
  const niveaux = [...new Set(annonces.map((a) => a.niveau))].filter((n) => n > de).sort((a, b) => b - a);
  const couts = (niveau) => {
    const { lignes: donnees, manque } = repas(de, niveau, disponibles, resByNom, xpNiveaux);
    const plan = planNourriture(manque, ressources);
    const nourriture = plan.cout + donnees.reduce((t, l) => t + valeur(l), 0);
    return { niveau, nourriture, investi: prixFamilier + nourriture, surcout: surcoutProbable(plan), complet: plan.complet };
  };
  const lignes = niveaux.map((niveau) => {
    const c = couts(niveau);
    const enVente = reelles.filter((a) => a.niveau === niveau);
    const prix = Math.min(...(enVente.length ? enVente : annonces.filter((a) => a.niveau === niveau)).map((a) => a.prix));
    const concurrent = reelles.filter((a) => a.niveau > niveau && a.prix <= prix).sort((a, b) => a.prix - b.prix)[0] || null;
    const benefice = c.complet && !concurrent ? (prix - 1) * (1 - TAXE) - c.investi : null;
    return { ...c, prix, monPrix: !enVente.length, benefice, rentable: benefice != null && benefice / c.investi >= MARGE_MIN, battuPar: concurrent?.niveau ?? null };
  });
  const surHdv = lignes.filter((l) => !l.monPrix);
  const meilleur = surHdv.filter((l) => l.benefice != null).sort((a, b) => b.benefice - a.benefice)[0] || null;
  const conseille = conseiller(surHdv);
  const auDessus = (niveau) => {
    const c = couts(niveau);
    const investi = c.investi + c.surcout;
    const gainVise = conseille ? conseille.benefice - conseille.surcout + RENDEMENT_MIN * Math.max(0, investi - conseille.investi - conseille.surcout) : 0;
    return { ...c, prixMini: c.complet ? Math.ceil((investi + Math.max(gainVise, MARGE_MIN * investi)) / (1 - TAXE)) + 1 : null };
  };
  const prixArret = Math.floor((Math.max(0, meilleur?.benefice ?? 0) + prixFamilier) / (1 - TAXE)) + 1;
  return { lignes, meilleur, conseille, auDessus, prixArret, prixFamilier, termine: surHdv.some((l) => l.prix <= prixArret) };
}

/** Quantités achetées pour une opération, lignes cochées et achats partiels confondus. */
export function totalAchete(achat) {
  const total = {};
  for (const [nom, qte] of Object.entries(achat.acquisPartiel || {})) if (qte > 0) total[nom] = qte;
  for (const [nom, l] of Object.entries(achat.nourritureAchetee || {})) total[nom] = (total[nom] || 0) + l.quantite;
  return total;
}

/** Nourriture encore disponible chez d'autres familiers : achetée mais pas donnée, ou en trop une
 *  fois le nourrissage terminé (nourritureDonnee). Sans ce détail, on suppose que tout a été donné. */
export function nourritureReutilisable(achats, achatId) {
  return achats
    .filter((a) => a.id !== achatId && (a.nourritureDonnee || (a.statut !== 'termine' && !a.nourriFait)))
    .map((a) => ({
      achatId: a.id,
      familierNom: a.familierNom,
      ressources: Object.fromEntries(Object.entries(totalAchete(a))
        .map(([nom, qte]) => [nom, qte - (a.nourritureDonnee?.[nom] || 0)])
        .filter(([, qte]) => qte > 0)),
    }))
    .filter((a) => Object.keys(a.ressources).length);
}

/**
 * Quoi donner, dans l'ordre, pour aller de `de` à `cible` sans gaspiller : l'XP la moins chère
 * d'abord, et juste la quantité utile de la dernière ressource.
 */
export function repas(de, cible, disponibles, resByNom, xpNiveaux) {
  const prixXp = (r) => (r.prixLot > 0 && r.lot > 0 ? coutXp(r) : Infinity);
  const choix = Object.entries(disponibles)
    .map(([nom, quantite]) => ({ r: resByNom.get(nom), quantite }))
    .filter(({ r, quantite }) => r?.xp > 0 && quantite > 0)
    .sort((a, b) => (prixXp(a.r) === prixXp(b.r) ? 0 : prixXp(a.r) - prixXp(b.r)));
  let xp = xpNiveaux[de];
  const lignes = [];
  for (const { r, quantite } of choix) {
    if (xp >= xpNiveaux[cible]) break;
    const donner = Math.min(quantite, Math.ceil((xpNiveaux[cible] - xp) / r.xp - 1e-9));
    xp += Math.floor(donner * r.xp + 1e-6); // XP arrondie à l'inférieur par repas
    let niveau = de;
    while (niveau < 100 && xpNiveaux[niveau + 1] <= xp) niveau += 1;
    lignes.push({ nom: r.nom, quantite: donner, niveau });
  }
  return { lignes, manque: Math.max(0, xpNiveaux[cible] - xp) };
}

export const PRIX_CONFIRMES_MIN = 10;  // nombre de vrais prix à comparer avant d'acheter
export const ECART_NEGLIGEABLE = 0.10; // part du bénéfice en dessous de laquelle chercher encore ne vaut pas le coup

/** Parmi les ressources confirmées, celles qui donnent le plan le moins cher : écarter les plus chères
 *  laisse acheter un peu plus des autres. On en garde au moins 3 pour ne pas vider un seul stock. */
function meilleuresConfirmees(besoin, confirmes) {
  const triees = [...confirmes].sort((a, b) => coutXp(a) - coutXp(b));
  let choix = triees;
  let cout = Infinity;
  for (let k = Math.min(3, triees.length); k <= triees.length; k++) {
    const plan = planNourriture(besoin, triees.slice(0, k));
    if (plan.complet && plan.cout < cout) { cout = plan.cout; choix = triees.slice(0, k); }
  }
  return choix;
}

/**
 * Plan fait avec les seuls prix vérifiés dès qu'ils suffisent : ceux du catalogue sont souvent trop
 * optimistes. `arrete` : assez de prix comparés, et en vérifier d'autres rapporterait peu.
 * `candidats` : les prochains prix à vérifier, les plus prometteurs d'abord.
 * `chercher` : true = toujours chercher moins cher, false = s'arrêter, sinon automatique.
 */
export function choisirPlan({ besoin, ressources, achetes, resByNom, benefice, chercher }) {
  const ideal = planAvecAchats(besoin, ressources, achetes, resByNom);
  const confirmes = ressources.filter((r) => r.confirmed && r.prixLot > 0 && !r.indisponible);
  const retenues = meilleuresConfirmees(besoin, confirmes);
  const sur = planAvecAchats(besoin, retenues, achetes, resByNom);
  const possible = sur.complet;
  const plan = possible ? sur : ideal;
  const gainMax = Math.max(0, sur.cout - ideal.cout);
  const nbConfirmes = confirmes.length;

  const requis = new Set(plan.lignes.filter((l) => !l.achetee && !l.ressource.confirmed).map((l) => l.ressource.nom));
  const aVerifier = ressources
    .filter((r) => !r.confirmed && r.prixLot > 0 && !r.indisponible && !achetes[r.nom])
    .filter((r) => requis.has(r.nom) || 100 * r.lot * r.xp >= besoin * 0.03) // sinon trop de clics pour trop peu d'XP
    .sort((a, b) => coutXp(a) - coutXp(b));

  const toutAchete = plan.complet && plan.lignes.every((l) => l.achetee);
  const suffisant = nbConfirmes >= PRIX_CONFIRMES_MIN && gainMax <= ECART_NEGLIGEABLE * Math.max(0, benefice);
  const arrete = toutAchete || (possible && (chercher === false || aVerifier.length === 0 || (chercher !== true && suffisant)));
  const manquants = Math.max(1, PRIX_CONFIRMES_MIN - nbConfirmes, requis.size);
  const choisis = new Set([...requis, ...aVerifier.map((r) => r.nom).filter((nom) => !requis.has(nom))].slice(0, manquants));
  return { plan, arrete, possible, gainMax, retenues, confirmes, nbConfirmes, candidats: arrete ? [] : aVerifier.filter((r) => choisis.has(r.nom)) };
}

/** Où en est la nourriture : XP possédée, XP dont le prix est confirmé, et ce qu'il reste à payer. */
export function avancement(besoinTotal, acquis, lignes, resByNom) {
  const xp = (l) => l.quantite * l.ressource.xp;
  const somme = (liste, f) => liste.reduce((t, l) => t + f(l), 0);
  const aAcheter = lignes.filter((l) => !l.achetee);
  const confirmees = aAcheter.filter((l) => resByNom.get(l.ressource.nom)?.confirmed);
  const possede = Math.min(besoinTotal, Math.round(acquis + somme(lignes.filter((l) => l.achetee), xp)));
  return {
    possede,
    confirme: Math.min(besoinTotal - possede, Math.round(somme(confirmees, xp))),
    manque: besoinTotal - possede,
    resteAPayer: somme(aAcheter, (l) => l.cout),
    prixAVerifier: aAcheter.length - confirmees.length,
  };
}
