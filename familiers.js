import { operations, aDecouvrir, prixMaxLot, MARGE_MIN, TAXE } from './familiers-calc.mjs?v=20270102c';
import {
  normalizeNom, parsePrix, parseCollage, formatKamas,
  allEffectiveResources, calcReadyResources, effectiveFamiliers,
  seuilRepérageNiveau100, aRenseigner, aVerifier, classement, coupCourt,
  choisirPlan, PRIX_CONFIRMES_MIN, avancement, comparerNiveaux, parseAnnonce, GRATUIT, annoncesReelles, sansAnnoncesInutiles, nourritureReutilisable, totalAchete, repas, LOT, SALE_STALE_MS,
} from './familiers-domain.mjs?v=20270102c';
import { loadFamiliersData, saveFamiliersData, markDeletedLocal, uid } from './familiers-storage.mjs?v=20270102c';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Quel familier/opération est affiché est une préférence d'affichage locale (pas une
// donnée à synchroniser) : sans ça, un rechargement de page ferme silencieusement le
// guide en cours (prix confirmés, achats partiels...) même si tout est bien enregistré,
// obligeant à recliquer "Lancer cette opération" pour le reprendre.
const UI_STATE_KEY = 'familiers:ui-state:v1';
function loadUiState() {
  try { return JSON.parse(localStorage.getItem(UI_STATE_KEY)) || {}; } catch { return {}; }
}
function saveUiState() {
  try {
    localStorage.setItem(UI_STATE_KEY, JSON.stringify({
      selectedFamilierNom: state.selectedFamilierNom,
      activeAchatId: state.activeAchatId,
    }));
  } catch { /* stockage indisponible, tant pis */ }
}

const state = {
  catalogue: null,
  data: null,
  view: 'classement',
  selectedFamilierNom: null,
  activeAchatId: null,
  resPage: 50,
  niveauxPerso: {},
  filters: { search: '', bonus: '', type: '', budget: null, favoris: false },
  resFilters: { search: '', type: '', niveauMin: null, sort: 'nom' },
};

// ---------- utilitaires DOM ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function showModal(innerHtml) {
  $('#fam-modal-box').innerHTML = innerHtml;
  $('#fam-modal-overlay').classList.remove('hidden');
}
function closeModal() { $('#fam-modal-overlay').classList.add('hidden'); }
$('#fam-modal-overlay').addEventListener('click', (e) => { if (e.target.id === 'fam-modal-overlay') closeModal(); });

// ---------- persistance ----------
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const { ok } = await saveFamiliersData(supabaseClient, state.data);
    if (!ok) alert("Impossible d'enregistrer : vérifie ta connexion internet.");
  }, 400);
}

function upsertById(arr, id, patch, extra = {}) {
  const now = new Date().toISOString();
  const idx = arr.findIndex((x) => x.id === id);
  if (idx === -1) {
    arr.push({ id, ...extra, ...patch, updatedAt: now });
  } else {
    arr[idx] = { ...arr[idx], ...patch, updatedAt: now };
  }
}

function updateRes(nom, patch) {
  upsertById(state.data.familiersResOverrides, nom, patch);
  scheduleSave();
  render();
}

function updateFamilierMeta(nom, patch) {
  upsertById(state.data.familiersFamilierMeta, nom, patch);
  scheduleSave();
  render();
}

function updateAnnonce(id, familierNom, patch) {
  upsertById(state.data.familiersAnnonceOverrides, id, patch, { familierNom });
  scheduleSave();
  render();
}

function upsertAchat(id, patch, extra = {}) {
  upsertById(state.data.familiersAchats, id, patch, extra);
  scheduleSave();
  render();
}

function upsertVente(id, patch, extra = {}) {
  upsertById(state.data.familiersVentes, id, patch, extra);
  scheduleSave();
  render();
}

function deleteVente(id) {
  state.data.familiersVentes = state.data.familiersVentes.filter((v) => v.id !== id);
  markDeletedLocal(state.data, id);
  scheduleSave();
  render();
}

// ---------- données dérivées ----------
function allRes() { return allEffectiveResources(state.catalogue.ressources, state.data.familiersResOverrides); }
function calcRes() { return calcReadyResources(allRes()); }
function allFam() { return effectiveFamiliers(state.catalogue.familiers, state.data.familiersAnnonceOverrides, state.data.familiersFamilierMeta); }
function xpNiveaux() { return state.catalogue.xpNiveaux; }
function seuil() { return seuilRepérageNiveau100(calcRes(), xpNiveaux()); }

function toutesBonus() {
  const set = new Set();
  state.catalogue.familiers.forEach((f) => f.bonus.forEach((b) => set.add(b.replace(/^-?\d+%?\s*/, ''))));
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
}

// ---------- vue : navigation ----------
function switchView(view) {
  state.view = view;
  $$('.tab-btn[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $$('[data-view-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.viewPanel !== view));
  render();
}

$$('.tab-btn[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

// ======================================================================
// CLASSEMENT
// ======================================================================
function filteredClassement() {
  let lignes = classement(allFam(), calcRes(), xpNiveaux());
  const f = state.filters;
  if (f.search) lignes = lignes.filter((l) => normalizeNom(l.familier.nom).includes(normalizeNom(f.search)));
  if (f.bonus) lignes = lignes.filter((l) => l.familier.bonus.some((b) => b.includes(f.bonus)));
  if (f.type) lignes = lignes.filter((l) => l.familier.type === f.type);
  if (f.budget != null) lignes = lignes.filter((l) => l.operation.investi <= f.budget);
  if (f.favoris) lignes = lignes.filter((l) => l.familier.favori);
  return lignes;
}

const prixAchatTexte = (prix) => (prix === GRATUIT ? 'gratuit' : formatKamas(prix));
const margeTexte = (marge) => (marge > 10 ? 'plus de 1 000 %' : `${(marge * 100).toFixed(1)}%`);

/** Enregistre un prix à un niveau, sans rafraîchir l'écran. */
function poserPrix(familier, niveau, prix, monPrix = false) {
  const existantes = familier.annonces.filter((a) => a.niveau === niveau);
  const ids = existantes.length ? existantes.map((a) => a.id) : [uid()];
  ids.forEach((id) => upsertById(state.data.familiersAnnonceOverrides, id, { niveau, prix, monPrix }, { familierNom: familier.nom }));
}

$('#fam-ajouter-btn').addEventListener('click', () => {
  showModal(`
    <h3>Ajouter un familier</h3>
    <label>Familier <input type="text" id="fam-a-nom" list="fam-a-noms" autocomplete="off"></label>
    <datalist id="fam-a-noms">${allFam().map((f) => `<option value="${escapeHtml(f.nom)}">`).join('')}</datalist>
    <label>Son niveau actuel <input type="number" id="fam-a-niveau" value="0" min="0" max="99"></label>
    <label>Prix d'achat (0 si tu l'as gagné) <input type="text" id="fam-a-prix" value="0" autocomplete="off"></label>
    <label>Annonces HDV de niveau supérieur, sans capacité, une par ligne (niveau, espace, prix)
      <textarea id="fam-a-annonces" rows="5" placeholder="100 8M&#10;85 3,6M&#10;71 2800000"></textarea></label>
    <div class="modal-actions">
      <button type="button" class="cancel-btn" id="fam-a-annuler">Annuler</button>
      <button type="button" class="primary-btn" id="fam-a-valider">Ajouter</button>
    </div>`);
  $('#fam-a-nom').focus();
  $('#fam-a-annuler').addEventListener('click', closeModal);
  $('#fam-a-valider').addEventListener('click', () => {
    const familier = allFam().find((f) => normalizeNom(f.nom) === normalizeNom($('#fam-a-nom').value));
    if (!familier) { alert('Familier inconnu : choisis-le dans la liste proposée.'); return; }
    const niveau = Number($('#fam-a-niveau').value);
    if (!Number.isInteger(niveau) || niveau < 0 || niveau > 99) { alert('Le niveau doit être entre 0 et 99.'); return; }
    const achat = parsePrix($('#fam-a-prix').value);
    if (achat.erreur) { alert(achat.erreur); return; }
    const annonces = $('#fam-a-annonces').value.split('\n').filter((t) => t.trim()).map(parseAnnonce);
    const erreur = annonces.find((a) => a.erreur)?.erreur;
    if (erreur) { alert(erreur); return; }
    if (!annonces.some((a) => a.niveau > niveau && a.prix > 0)) { alert(`Ajoute au moins une annonce au-dessus du niveau ${niveau}, pour savoir à combien il peut se vendre.`); return; }
    annonces.filter((a) => a.niveau > niveau).forEach((a) => poserPrix(allFam().find((f) => f.nom === familier.nom), a.niveau, a.prix));
    poserPrix(familier, niveau, achat.valeur || GRATUIT);
    upsertById(state.data.familiersFamilierMeta, familier.nom, { niveauAchatChoisi: niveau });
    Object.assign(state.filters, { search: '', bonus: '', type: '', budget: null, favoris: false });
    ['#fam-search', '#fam-filter-bonus', '#fam-filter-type', '#fam-filter-budget'].forEach((sel) => { $(sel).value = ''; });
    $('#fam-filter-favoris').checked = false;
    state.selectedFamilierNom = familier.nom;
    state.activeAchatId = null;
    saveUiState();
    scheduleSave();
    closeModal();
    render();
  });
});

const enVente = (nom) => state.data.familiersVentes.filter((v) => !v.vendu && v.familierNom === nom);

function modifierPrixVente(id) {
  const vente = state.data.familiersVentes.find((v) => v.id === id);
  const plancher = Math.ceil(vente.investi / (1 - TAXE));
  const saisie = prompt(`${vente.familierNom} niveau ${vente.niveau} : nouveau prix de mise en vente ?\n(en dessous de ${formatKamas(plancher)}, tu perds de l'argent)`, String(vente.prixVentePrevu));
  if (saisie === null) return;
  const { valeur, erreur } = parsePrix(saisie);
  if (erreur) { alert(erreur); return; }
  upsertVente(id, { prixVentePrevu: valeur, prixModifieAt: new Date().toISOString() });
}

function marquerVendu(id) {
  const vente = state.data.familiersVentes.find((v) => v.id === id);
  const prix = prompt(`${vente.familierNom} niveau ${vente.niveau} : à quel prix l'as-tu vendu ?`, String(vente.prixVentePrevu));
  if (prix === null) return;
  const { valeur, erreur } = parsePrix(prix);
  if (erreur) { alert(erreur); return; }
  upsertVente(id, { vendu: true, prixReel: valeur, dateVente: new Date().toISOString() });
}

let dernierFamilierMontre = null;

function renderClassement() {
  const lignes = filteredClassement();
  $('#fam-classement-count').textContent = `${lignes.length} familier(s) classé(s)`;

  if (!state.selectedFamilierNom && lignes[0]) state.selectedFamilierNom = lignes[0].familier.nom;

  const bonusSelect = $('#fam-filter-bonus');
  if (bonusSelect.children.length <= 1) {
    toutesBonus().forEach((b) => bonusSelect.appendChild(h(`<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`)));
  }

  const list = $('#fam-classement-list');
  if (lignes.length === 0) {
    list.innerHTML = '<p class="empty-state">Aucun familier classé pour l\'instant — passe par Repérage pour en ajouter.</p>';
  } else {
    list.innerHTML = `<table><tbody>${lignes.map((l) => `
      <tr class="fam-row ${l.familier.nom === state.selectedFamilierNom ? 'active' : ''} ${l.incertain ? 'fam-row-incertain' : ''}" data-nom="${escapeHtml(l.familier.nom)}">
        <td>${l.familier.favori ? '⭐ ' : ''}${escapeHtml(l.familier.nom)}${l.incertain ? ' <span class="badge no-data">incertain</span>' : ''}${enVente(l.familier.nom).length ? ' <span class="badge fam-badge-achete">en vente</span>' : ''}</td>
        <td style="text-align:right; color:${l.operation.benefice >= 0 ? 'var(--rentable)' : 'var(--pas-rentable)'}">${formatKamas(l.operation.benefice)}</td>
        <td style="text-align:right">${l.operation.marge > 10 ? '> 1 000' : (l.operation.marge * 100).toFixed(0)}%</td>
      </tr>`).join('')}</tbody></table>`;
    $$('.fam-row', list).forEach((row) => row.addEventListener('click', () => {
      if (row.dataset.nom === state.selectedFamilierNom) return; // déjà sélectionné, ne ferme pas le guide ouvert
      state.selectedFamilierNom = row.dataset.nom;
      state.activeAchatId = null;
      saveUiState();
      render();
    }));
  }

  // amène le familier sélectionné à l'écran, seulement quand il change pour ne pas gêner le défilement
  const active = $('.fam-row.active', list);
  if (active && state.view === 'classement' && state.selectedFamilierNom !== dernierFamilierMontre) {
    dernierFamilierMontre = state.selectedFamilierNom;
    const ecart = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (ecart < 0 || ecart + active.offsetHeight > list.clientHeight) list.scrollTop += ecart - list.clientHeight / 2;
  }

  renderVerdict(lignes.find((l) => l.familier.nom === state.selectedFamilierNom));
}

function renderVerdict(ligne) {
  const panel = $('#fam-verdict-panel');
  if (!ligne) { panel.innerHTML = '<p class="hint">Sélectionne un familier dans le classement.</p>'; return; }
  const { familier, operation: op, auMieux, incertain, aRevérifier } = ligne;
  let verdictClass = 'fam-verdict-bon', verdictTexte = 'Bon plan';
  if (op.benefice < 0) { verdictClass = 'fam-verdict-a-eviter'; verdictTexte = 'À éviter'; }
  else if (op.marge < MARGE_MIN) { verdictClass = 'fam-verdict-trop-juste'; verdictTexte = 'Trop juste'; }

  const toutesOps = operations(sansAnnoncesInutiles(annoncesReelles(familier)), calcRes(), xpNiveaux());
  const court = coupCourt(toutesOps, op);
  const ventes = enVente(familier.nom);
  const enCours = state.data.familiersAchats.find((a) => a.familierNom === familier.nom && a.statut !== 'termine');

  panel.innerHTML = `
    ${ventes.map((v) => `<div class="fam-en-vente"><span>✓ <strong>${escapeHtml(v.familierNom)} niveau ${v.niveau} en vente</strong><br>à <button type="button" class="fam-prix-vente" data-prix-vente="${v.id}" title="Modifier le prix de vente">${formatKamas(v.prixVentePrevu)} ✎</button> depuis le ${new Date(v.createdAt).toLocaleDateString('fr-FR')}</span>
      <button type="button" class="primary-btn" data-vendu="${v.id}">Il est vendu</button></div>`).join('')}
    <div class="fam-verdict-title ${verdictClass}">${escapeHtml(familier.nom)} — ${verdictTexte}</div>
    <div class="fam-verdict-sub">
      Niveau ${op.de} → ${op.a}
      ${incertain ? '<span class="badge no-data">incertain (prix niveau 100 trop haut vs prix moyen)</span>' : ''}
      ${aRevérifier ? '<span class="fam-stale">⏱ prix à revérifier (plus de 3 jours)</span>' : ''}
      <span class="fam-favori-star" id="fam-fav-toggle" title="Favori">${familier.favori ? '⭐' : '☆'}</span>
    </div>
    <p><strong>Bénéfice net : ${formatKamas(op.benefice)}</strong> (marge ${margeTexte(op.marge)})</p>
    <p class="hint">Investi : ${formatKamas(op.investi)} (familier ${prixAchatTexte(op.prixFamilier)} + nourriture ${formatKamas(op.plan.cout)})<br>
       Récupéré après taxe (${TAXE * 100}%) : ${formatKamas(op.vente * (1 - TAXE))}</p>
    ${court ? `<div class="fam-coup-court"><strong>Coup court possible :</strong> niveau ${court.de} → ${court.a}, bénéfice ${formatKamas(court.benefice)}, marge ${margeTexte(court.marge)}</div>` : ''}
    <div id="fam-niveaux"></div>
    <div class="form-actions ${enCours && enCours.id === state.activeAchatId ? 'hidden' : ''}"><button type="button" class="primary-btn" id="fam-lancer-btn">${enCours ? "Reprendre l'opération en cours" : ventes.length ? 'Lancer une nouvelle opération' : 'Lancer cette opération'}</button></div>
    <div id="fam-guide-root"></div>
  `;

  $$('[data-prix-vente]', panel).forEach((btn) => btn.addEventListener('click', () => modifierPrixVente(btn.dataset.prixVente)));
  $$('[data-vendu]', panel).forEach((btn) => btn.addEventListener('click', () => marquerVendu(btn.dataset.vendu)));
  $('#fam-fav-toggle').addEventListener('click', () => updateFamilierMeta(familier.nom, { favori: !familier.favori }));
  $('#fam-lancer-btn').addEventListener('click', () => {
    const id = enCours?.id ?? uid();
    if (!enCours) {
      upsertAchat(id, { familierNom: familier.nom, niveauAchat: op.de, niveauCible: op.a, nourritureAchetee: {}, familierAchete: false, statut: 'prix' }, { id, createdAt: new Date().toISOString() });
    }
    state.activeAchatId = id;
    saveUiState();
    render();
  });

  renderNiveaux($('#fam-niveaux'), familier, op, auMieux);

  if (state.activeAchatId) {
    const achat = state.data.familiersAchats.find((a) => a.id === state.activeAchatId);
    if (achat && achat.familierNom === familier.nom) renderGuide($('#fam-guide-root'), achat, familier);
  }
}

let focusSaisieAnnonce = false;

/** "Jusqu'à quel niveau le monter ?" : tient compte de l'opération en cours s'il y en a une. */
function renderNiveaux(root, familier, op, auMieux) {
  const achat = state.data.familiersAchats.find((a) => a.id === state.activeAchatId && a.familierNom === familier.nom);
  const de = achat ? achat.niveauAchat : op.de;
  const cible = achat ? achat.niveauCible : op.a;
  const { lignes, meilleur, conseille, auDessus, prixArret, termine, prixFamilier } = comparerNiveaux(familier, de, calcRes(), xpNiveaux(), new Map(allRes().map((r) => [r.nom, r])), achat);
  if (!lignes.length) return;

  const enregistrerPrix = (niveau, prix) => {
    poserPrix(familier, niveau, prix);
    scheduleSave();
    render();
  };

  let verdict = 'Aucun niveau rentable pour le moment';
  if (conseille) verdict = `Niveau conseillé : ${conseille.niveau}, bénéfice ${formatKamas(conseille.benefice)}`;
  else if (meilleur?.benefice > 0) verdict = `Meilleur niveau : ${meilleur.niveau}, mais trop juste (bénéfice ${formatKamas(meilleur.benefice)})`;

  const plusHautHdv = Math.max(de, ...lignes.filter((l) => !l.monPrix).map((l) => l.niveau));
  const perso = state.niveauxPerso[familier.nom];
  const niveauxLibres = [...new Set([...[10, 20, 30, 40, 50, 60, 70, 80, 90, 100], ...lignes.filter((l) => l.monPrix).map((l) => l.niveau), ...(perso ? [perso] : [])])]
    .filter((n) => n > plusHautHdv).sort((a, b) => a - b).map(auDessus).filter((l) => l.complet);
  const monPrixA = (niveau) => lignes.find((l) => l.monPrix && l.niveau === niveau)?.prix;

  const enVenteHdv = new Set(familier.annonces.filter((a) => a.niveau != null && a.prix > 0).map((a) => a.niveau));

  root.innerHTML = `<div class="fam-niveaux">
    <strong>Prix d'achat du familier</strong>
    <p class="hint">Le moins cher en vente, sans capacité. Le niveau 0 est souvent le plus intéressant. Mets 0 kama si tu l'as gagné.</p>
    <div class="fam-achat">
      <label>Niveau <input type="number" id="fam-achat-niveau" min="0" max="99" value="${de}"></label>
      <label>Prix <input type="text" id="fam-achat-prix" value="${prixFamilier === GRATUIT ? 0 : prixFamilier}" autocomplete="off"></label>
      <button type="button" class="primary-btn" id="fam-achat-ok">Enregistrer</button>
      ${!achat && enVenteHdv.size > 2 ? `<button type="button" class="fam-lien" id="fam-achat-retirer">Niveau ${de} plus en vente</button>` : ''}
    </div>
    ${!achat?.familierAchete && auMieux.de !== de ? `<p class="hint">Acheter au niveau ${auMieux.de} à ${prixAchatTexte(auMieux.prixFamilier)} rapporterait ${op.de === de ? `${formatKamas(Math.round(auMieux.benefice - op.benefice))} de ` : ''}plus.<button type="button" class="fam-lien" id="fam-achat-mieux">Choisir le niveau ${auMieux.de}</button></p>` : ''}
  </div>
  <div class="fam-niveaux">
    <strong>Jusqu'à quel niveau le monter ?</strong>
    <p class="hint">Pars du plus haut niveau en vente et descends. Une annonce à la fois, sans capacité : niveau, espace, prix.</p>
    <div class="fam-saisie">
      <input type="text" id="fam-saisie-annonce" placeholder="ex : 83 3,5M" autocomplete="off" aria-label="Annonce : niveau puis prix">
      <button type="button" class="primary-btn" id="fam-saisie-ajouter">Ajouter</button>
    </div>
    <div class="fam-bilan ${meilleur?.rentable ? 'fam-bilan-ok' : ''}">
      <strong>${verdict}</strong>
      ${conseille && meilleur !== conseille ? `<div>Le ${meilleur.niveau} rapporterait ${formatKamas(Math.round(meilleur.benefice - conseille.benefice))} de plus, mais il faudrait avancer ${formatKamas(Math.round(meilleur.investi - conseille.investi))} de plus.</div>` : ''}
      ${conseille?.surcout > 0 ? '<div>⚠️ Nourriture estimée avec des prix jamais vérifiés : elle coûtera sans doute plus cher.</div>' : ''}
      <div>${termine ? '✓ Tu peux arrêter : les niveaux en dessous ne feront pas mieux.' : `Continue jusqu'à une annonce à ${formatKamas(prixArret)} ou moins.`}</div>
    </div>
    ${lignes.map((l) => `<div class="fam-niveau-ligne ${l.niveau === cible ? 'fam-niveau-cible' : ''}">
      <span class="fam-niveau-nom">Niv. ${l.niveau}</span>
      <span class="fam-niveau-prix">${formatKamas(l.prix)}${l.monPrix ? '<br><small>ton prix</small>' : ''}</span>
      <span class="fam-niveau-resultat">${l.battuPar != null ? `ignoré : le ${l.battuPar} est moins cher` : l.benefice == null ? 'pas assez de ressources connues' : `<strong>${formatKamas(l.benefice)}</strong> de bénéfice <span class="hint">(nourriture ${formatKamas(Math.round(l.nourriture))})</span>`}${l === conseille ? ' <span class="badge fam-badge-achete">conseillé</span>' : l === meilleur && l.benefice > 0 ? ' <span class="badge fam-badge-deja-pris">plus gros bénéfice</span>' : ''}</span>
      ${l.niveau === cible ? '<span class="hint">visé</span>' : achat && l.benefice != null ? `<button type="button" class="secondary-btn" data-viser="${l.niveau}">Viser</button>` : ''}
      <button type="button" class="fam-lien" data-retirer="${l.niveau}" title="Plus en vente" aria-label="Retirer le niveau ${l.niveau}">✕</button>
    </div>`).join('')}
  </div>
  ${niveauxLibres.length ? `<div class="fam-niveaux">
    <strong>Viser plus haut que l'HDV (niveau ${plusHautHdv})</strong>
    <p class="hint">Personne ne vend au-dessus : tu fixes ton prix. Mais rien ne garantit qu'un acheteur le paiera.</p>
    ${niveauxLibres.map((l) => `<div class="fam-niveau-ligne ${l.niveau === cible ? 'fam-niveau-cible' : ''}">
      <span class="fam-niveau-nom">Niv. ${l.niveau}</span>
      <span class="fam-niveau-resultat">vaut le coup à partir de <strong>${formatKamas(l.prixMini)}</strong> <span class="hint">(nourriture ${formatKamas(Math.round(l.nourriture))})</span></span>
      <input type="text" data-mon-prix="${l.niveau}" value="${monPrixA(l.niveau) ?? ''}" placeholder="ton prix" autocomplete="off" aria-label="Ton prix de vente au niveau ${l.niveau}">
      <button type="button" class="secondary-btn" data-viser-haut="${l.niveau}">${l.niveau === cible ? 'Changer le prix' : 'Viser'}</button>
    </div>`).join('')}
    <div class="fam-niveau-ligne"><label>Un autre niveau <input type="number" id="fam-niveau-perso" min="${plusHautHdv + 1}" max="100" value="${perso ?? ''}"></label>
      <button type="button" class="secondary-btn" id="fam-niveau-perso-ok">Voir</button></div>
  </div>` : ''}`;

  const prixAchat = $('#fam-achat-prix', root);
  const choisirAchat = (niveau) => {
    upsertById(state.data.familiersFamilierMeta, familier.nom, { niveauAchatChoisi: niveau });
    if (achat) {
      upsertById(state.data.familiersAchats, achat.id, { niveauAchat: niveau, niveauCible: cible > niveau ? cible : op.a });
    }
  };
  $('#fam-achat-mieux', root)?.addEventListener('click', () => { choisirAchat(auMieux.de); scheduleSave(); render(); });
  const enregistrerAchat = () => {
    const niveau = Number($('#fam-achat-niveau', root).value);
    if (!Number.isInteger(niveau) || niveau < 0 || niveau > 99) { alert('Le niveau doit être entre 0 et 99.'); return; }
    const { valeur, erreur } = parsePrix(prixAchat.value);
    if (erreur) { alert(erreur); return; }
    choisirAchat(niveau);
    enregistrerPrix(niveau, valeur || GRATUIT);
  };
  // le prix affiché est celui de l'ancien niveau : le vider évite de l'enregistrer sur le nouveau
  $('#fam-achat-niveau', root).addEventListener('input', () => { prixAchat.value = ''; prixAchat.placeholder = 'son prix'; });
  prixAchat.addEventListener('keydown', (e) => { if (e.key === 'Enter') enregistrerAchat(); });
  // cliquer sélectionne tout : sinon taper 0 après 59 donne 590
  $$('.fam-achat input', root).forEach((input) => input.addEventListener('click', () => input.select()));
  $('#fam-achat-ok', root).addEventListener('click', enregistrerAchat);
  $('#fam-achat-retirer', root)?.addEventListener('click', () => enregistrerPrix(de, 0));

  const saisie = $('#fam-saisie-annonce', root);
  const ajouter = () => {
    const { niveau, prix, erreur } = parseAnnonce(saisie.value);
    if (erreur) { alert(erreur); return; }
    focusSaisieAnnonce = true;
    enregistrerPrix(niveau, prix);
  };
  saisie.addEventListener('keydown', (e) => { if (e.key === 'Enter') ajouter(); });
  $('#fam-saisie-ajouter', root).addEventListener('click', ajouter);
  if (focusSaisieAnnonce) { focusSaisieAnnonce = false; saisie.focus({ preventScroll: true }); }

  $$('[data-viser]', root).forEach((btn) => btn.addEventListener('click', () => upsertAchat(achat.id, { niveauCible: Number(btn.dataset.viser) })));
  const viserHaut = (niveau) => {
    const { valeur, erreur } = parsePrix($(`[data-mon-prix="${niveau}"]`, root).value);
    if (erreur || !valeur) { alert(erreur === 'Prix vide' || !valeur ? `Mets le prix auquel tu veux le vendre au niveau ${niveau}.` : erreur); return; }
    const enCours = achat || state.data.familiersAchats.find((a) => a.familierNom === familier.nom && a.statut !== 'termine');
    const id = enCours?.id ?? uid();
    poserPrix(familier, niveau, valeur, true);
    upsertById(state.data.familiersAchats, id, enCours ? { niveauCible: niveau }
      : { familierNom: familier.nom, niveauAchat: de, niveauCible: niveau, nourritureAchetee: {}, familierAchete: false, statut: 'prix' }, { createdAt: new Date().toISOString() });
    state.activeAchatId = id;
    saveUiState();
    scheduleSave();
    render();
  };
  $$('[data-viser-haut]', root).forEach((btn) => btn.addEventListener('click', () => viserHaut(Number(btn.dataset.viserHaut))));
  $$('[data-mon-prix]', root).forEach((input) => input.addEventListener('keydown', (e) => { if (e.key === 'Enter') viserHaut(Number(input.dataset.monPrix)); }));
  const voirNiveau = () => {
    const niveau = Number($('#fam-niveau-perso', root).value);
    if (!Number.isInteger(niveau) || niveau <= plusHautHdv || niveau > 100) { alert(`Le niveau doit être entre ${plusHautHdv + 1} et 100.`); return; }
    state.niveauxPerso[familier.nom] = niveau;
    render();
  };
  $('#fam-niveau-perso-ok', root)?.addEventListener('click', voirNiveau);
  $('#fam-niveau-perso', root)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') voirNiveau(); });
  $$('[data-retirer]', root).forEach((btn) => btn.addEventListener('click', () => {
    const niveau = Number(btn.dataset.retirer);
    if (!lignes.some((l) => !l.monPrix && l.niveau !== niveau)) { alert("Ajoute d'abord une autre annonce."); return; }
    if (achat && niveau === cible) { alert("C'est le niveau visé : vise d'abord un autre niveau."); return; }
    enregistrerPrix(niveau, 0);
  }));
}

// ---------- guidage (étapes 2 et 3) ----------

/** XP déjà sécurisée par ce qui a été acheté/nourri jusqu'ici pour cet achat, quelle que
 *  soit la ressource (même si son prix a depuis changé ou qu'elle est devenue
 *  indisponible : ce qui est déjà acheté reste acquis). */
function xpDejaAcquis(achat, resByNom) {
  const acquis = achat.acquisPartiel || {};
  return Object.entries(acquis).reduce((s, [nom, qte]) => {
    const r = resByNom.get(nom);
    return s + (r ? qte * r.xp : 0);
  }, 0);
}

const figerLigne = (l) => ({ lots: l.lots, quantite: l.quantite, cout: l.cout });

/** Les anciennes opérations n'enregistraient que le nom des ressources cochées, sans la
 *  quantité : on la reprend du plan. Une ressource aussi déclarée via "J'en ai déjà
 *  acheté..." est laissée de côté pour ne pas la compter deux fois. */
function reprendreAnciennesCoches(achat, plan) {
  const noms = achat.nourritureAcheteeNoms || [];
  const lignes = plan.lignes.filter((l) => !l.achetee && noms.includes(l.ressource.nom) && !((achat.acquisPartiel || {})[l.ressource.nom] > 0));
  if (!lignes.length) return achat;
  const repris = lignes.map((l) => l.ressource.nom);
  upsertById(state.data.familiersAchats, achat.id, {
    nourritureAchetee: { ...(achat.nourritureAchetee || {}), ...Object.fromEntries(lignes.map((l) => [l.ressource.nom, figerLigne(l)])) },
    nourritureAcheteeNoms: noms.filter((n) => !repris.includes(n)),
  });
  scheduleSave();
  return state.data.familiersAchats.find((a) => a.id === achat.id);
}

function marquerAchetee(achat, ligne, achetee) {
  const nom = ligne.ressource.nom;
  const nourritureAchetee = { ...(achat.nourritureAchetee || {}) };
  if (achetee) nourritureAchetee[nom] = figerLigne(ligne); else delete nourritureAchetee[nom];
  upsertAchat(achat.id, { nourritureAchetee, nourritureAcheteeNoms: (achat.nourritureAcheteeNoms || []).filter((n) => n !== nom) });
}

/** Ressources déjà en ta possession : saisies à la main ou reprises d'un autre familier. */
function renderReserve(root, achat, entries, acquis, besoinTotal) {
  const resByNom = new Map(allRes().map((r) => [r.nom, r]));
  const valeur = (nom, qte) => {
    const r = resByNom.get(nom);
    return r?.prixLot > 0 ? ` = ${formatKamas(Math.round((qte * r.prixLot) / r.lot))} <button type="button" class="fam-lien" data-prix="${escapeHtml(nom)}" title="Corriger ce prix">${formatKamas(r.prixLot)} le lot de ${r.lot} ✎</button>` : '';
  };
  const autres = nourritureReutilisable(state.data.familiersAchats, achat.id);
  const manque = Math.max(0, besoinTotal - acquis);
  root.innerHTML = `<div class="fam-reserve">
    <strong>Ressources que j'ai déjà</strong>
    ${entries.map(([nom, qte]) => `<div class="fam-reserve-ligne"><span>✓ ${escapeHtml(nom)} × ${qte}${valeur(nom, qte)}</span>
      <button type="button" class="fam-lien" data-oter="${escapeHtml(nom)}" aria-label="Retirer ${escapeHtml(nom)}">✕</button></div>`).join('')}
    ${entries.length ? `<p class="hint">${manque > 0 ? `${formatKamas(Math.round(acquis))} XP sur ${formatKamas(besoinTotal)} : la liste ci-dessous ne contient que ce qu'il manque.` : 'Tu as déjà assez pour atteindre le niveau visé : aucune nourriture à acheter.'}</p>` : ''}
    ${autres.map((a) => `<div class="fam-reserve-autre">
      <span>Acheté pour ${escapeHtml(a.familierNom)} : ${Object.entries(a.ressources).map(([nom, qte]) => `${escapeHtml(nom)} × ${qte}`).join(', ')}</span>
      <button type="button" class="primary-btn" data-reprendre="${escapeHtml(a.achatId)}">Utiliser ici</button></div>`).join('')}
    <div class="fam-saisie">
      <input type="text" id="fam-reserve-nom" list="fam-liste-ressources" placeholder="Nom de la ressource" autocomplete="off" aria-label="Nom de la ressource">
      <input type="number" id="fam-reserve-qte" min="1" placeholder="Qté" aria-label="Quantité">
      <button type="button" class="secondary-btn" id="fam-reserve-ajouter">Ajouter</button>
    </div>
  </div>`;
  if (!$('#fam-liste-ressources')) {
    document.body.appendChild(h(`<datalist id="fam-liste-ressources">${state.catalogue.ressources.filter((r) => r.xp > 0).map((r) => `<option value="${escapeHtml(r.nom)}">`).join('')}</datalist>`));
  }

  const ajouter = () => {
    const cherche = normalizeNom($('#fam-reserve-nom', root).value);
    const r = state.catalogue.ressources.find((x) => x.xp > 0 && normalizeNom(x.nom) === cherche);
    const qte = Number($('#fam-reserve-qte', root).value);
    if (!r) { alert('Ressource inconnue : choisis-la dans la liste proposée.'); return; }
    if (!Number.isInteger(qte) || qte <= 0) { alert('Quantité invalide'); return; }
    upsertAchat(achat.id, { acquisPartiel: { ...(achat.acquisPartiel || {}), [r.nom]: qte } });
  };
  $('#fam-reserve-ajouter', root).addEventListener('click', ajouter);
  $('#fam-reserve-qte', root).addEventListener('keydown', (e) => { if (e.key === 'Enter') ajouter(); });
  $$('[data-oter]', root).forEach((btn) => btn.addEventListener('click', () => {
    upsertAchat(achat.id, { acquisPartiel: Object.fromEntries(Object.entries(achat.acquisPartiel).filter(([nom]) => nom !== btn.dataset.oter)) });
  }));
  $$('[data-reprendre]', root).forEach((btn) => btn.addEventListener('click', () => {
    const { achatId, ressources } = autres.find((a) => a.achatId === btn.dataset.reprendre);
    const acquisPartiel = { ...(achat.acquisPartiel || {}) };
    for (const [nom, qte] of Object.entries(ressources)) acquisPartiel[nom] = (acquisPartiel[nom] || 0) + qte;
    const source = state.data.familiersAchats.find((a) => a.id === achatId);
    upsertById(state.data.familiersAchats, achatId, source.nourritureDonnee ? { nourritureDonnee: totalAchete(source) } : { acquisPartiel: {}, nourritureAchetee: {} });
    upsertAchat(achat.id, { acquisPartiel });
  }));
}

function corrigerPrix(r) {
  const saisie = prompt(`Prix des ${r.lot} "${r.nom}" ?`, String(r.prixLot));
  if (saisie === null) return;
  const { valeur, erreur } = parsePrix(saisie);
  if (erreur) { alert(erreur); return; }
  updateRes(r.nom, { prixLot: valeur, lot: LOT, confirmedAt: new Date().toISOString() });
}

let focusCandidat = false;

/** Les prix qu'il reste à vérifier, tous affichés d'un coup pour savoir combien il en reste. */
function renderCandidats(root, choix, plan) {
  if (!choix.candidats.length) return;
  const plusCher = choix.possible ? Math.max(...plan.lignes.filter((l) => !l.achetee).map((l) => l.ressource.coutXp)) : null;
  root.innerHTML = `<div class="fam-candidats"><strong>Prix à saisir : ${choix.candidats.length}</strong>
    <p class="hint">Regarde le prix des ${LOT} à l'HDV, corrige-le si besoin, puis Entrée. Ce ne sont pas encore des achats : l'outil choisira ensuite les moins chères.</p>
    ${choix.candidats.map((r) => `<div class="fam-candidat" data-nom="${escapeHtml(r.nom)}">
      <span class="fam-candidat-nom">${escapeHtml(r.nom)}</span>
      <label>Prix des ${LOT} <input type="text" value="${r.prixLot}" autocomplete="off"></label>
      <button type="button" class="secondary-btn" data-action="ok">Prix OK</button>
      <button type="button" class="cancel-btn" data-action="indispo">Indisponible</button>
      ${plusCher > 0 ? `<span class="hint">intéressant sous ${formatKamas(Math.floor(plusCher * r.xp * r.lot))}</span>` : ''}
    </div>`).join('')}</div>`;
  $$('.fam-candidat', root).forEach((ligne) => {
    const nom = ligne.dataset.nom;
    const input = $('input', ligne);
    const valider = () => {
      const { valeur, erreur } = parsePrix(input.value);
      if (erreur) { alert(erreur); return; }
      focusCandidat = true;
      updateRes(nom, { prixLot: valeur, lot: LOT, confirmedAt: new Date().toISOString() });
    };
    input.addEventListener('click', () => input.select());
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') valider(); });
    $('[data-action="ok"]', ligne).addEventListener('click', valider);
    $('[data-action="indispo"]', ligne).addEventListener('click', () => updateRes(nom, { indisponible: true, indisponibleAt: new Date().toISOString() }));
  });
  if (focusCandidat) {
    focusCandidat = false;
    const premier = $('.fam-candidat input', root);
    premier.focus({ preventScroll: true });
    premier.select();
  }
}

/** Rentabilité avec les seuls prix confirmés, pour ne pas annoncer un bénéfice basé sur des estimations. */
function opAuxPrixConfirmes(op, familier, achat, resByNom, ressources) {
  const { lignes } = comparerNiveaux(familier, achat.niveauAchat, ressources, xpNiveaux(), resByNom, achat);
  const ligne = lignes.find((l) => l.niveau === achat.niveauCible && l.benefice != null);
  if (!op || !ligne) return op;
  const net = op.vente * (1 - TAXE);
  const benefice = net - ligne.investi;
  return {
    ...op, investi: ligne.investi, benefice, marge: benefice / ligne.investi, rentable: benefice / ligne.investi >= MARGE_MIN,
    prixPlancher: Math.ceil(ligne.investi / (1 - TAXE)), prixMaxFamilier: Math.floor(net / (1 + MARGE_MIN) - ligne.nourriture),
  };
}

function renderGuide(root, achat, familier) {
  const besoinTotal = xpNiveaux()[achat.niveauCible] - xpNiveaux()[achat.niveauAchat];
  const resByNomAvant = new Map(allRes().map((r) => [r.nom, r]));
  const acquis = xpDejaAcquis(achat, resByNomAvant);
  const besoin = Math.max(0, besoinTotal - acquis);
  const ops = operations(annoncesReelles(familier, achat.niveauCible), calcRes(), xpNiveaux());
  const opEstimee = ops.find((o) => o.de === achat.niveauAchat && o.a === achat.niveauCible) || ops[0];
  const calculerPlan = () => choisirPlan({
    besoin, ressources: calcRes(), achetes: achat.nourritureAchetee || {}, resByNom: resByNomAvant,
    benefice: opEstimee?.benefice ?? 0, chercher: achat.chercherMoinsCher,
  });
  let choix = calculerPlan();
  const achatRepris = reprendreAnciennesCoches(achat, choix.plan);
  if (achatRepris !== achat) { achat = achatRepris; choix = calculerPlan(); }
  const plan = choix.plan;
  const op = choix.arrete ? opAuxPrixConfirmes(opEstimee, familier, achat, resByNomAvant, choix.retenues) : opEstimee;

  const resByNom = new Map(allRes().map((r) => [r.nom, r]));
  const nbAchetees = plan.lignes.filter((l) => l.achetee).length;

  const dejaAcheteEntries = Object.entries(achat.acquisPartiel || {}).filter(([, qte]) => qte > 0);

  const etat = avancement(besoinTotal, acquis, plan.lignes, resByNom);
  const totalXp = Math.round(acquis) + plan.lignes.reduce((t, l) => t + Math.floor(l.quantite * l.ressource.xp), 0);
  const pct = (xp) => (besoinTotal > 0 ? (xp / besoinTotal) * 100 : 100).toFixed(1);

  root.innerHTML = `<div class="fam-guide-section">
    <div class="fam-guide-progress">2. Nourriture${nbAchetees ? ` · <span class="fam-achetees-count">✓ ${nbAchetees} acheté(s)</span>` : ''}</div>
    <div id="fam-reserve"></div>
    <div class="fam-avancement">
      <strong>Où j'en suis pour le niveau ${achat.niveauCible}</strong>
      <div class="fam-barre"><span class="fam-barre-possede" style="width:${pct(etat.possede)}%"></span><span class="fam-barre-confirme" style="width:${pct(etat.confirme)}%"></span></div>
      <table class="fam-bilan-xp"><tbody>
        <tr class="fait"><td>✓ Ce que j'ai déjà</td><td>${formatKamas(Math.round(acquis))} XP</td><td></td></tr>
        ${plan.lignes.filter((l) => choix.arrete || l.achetee).map((l) => {
          const ok = l.achetee || resByNom.get(l.ressource.nom)?.confirmed;
          return `<tr class="${l.achetee ? 'fait' : ''}"><td>${l.achetee ? '✓ Acheté :' : '+ À acheter :'} ${l.quantite} ${escapeHtml(l.ressource.nom)}</td><td>${formatKamas(Math.floor(l.quantite * l.ressource.xp))} XP</td><td>${l.achetee ? '' : `${ok ? '' : '≈ '}${formatKamas(l.cout)} kamas`}</td></tr>`;
        }).join('')}
        ${choix.arrete
    ? `<tr class="total"><td>= Total</td><td>${formatKamas(totalXp)} / ${formatKamas(besoinTotal)} XP</td><td>${etat.resteAPayer > 0 ? `${formatKamas(etat.resteAPayer)} kamas` : ''}</td></tr>`
    : `<tr class="total"><td>Il manque</td><td>${formatKamas(etat.manque)} XP</td><td>≈ ${formatKamas(etat.resteAPayer)} kamas</td></tr>`}
      </tbody></table>
      ${choix.arrete ? `<div class="fam-etat fam-etat-ok">✓ <strong>Saisie terminée</strong> : ${etat.resteAPayer > 0 ? `c'est le moins cher parmi les ${choix.nbConfirmes} prix comparés, tu peux acheter.` : 'tu as toute la nourriture.'}</div>
      ${choix.gainMax > 0 && etat.resteAPayer > 0 ? `<div class="hint">Facultatif : comparer d'autres prix ferait économiser ${formatKamas(Math.round(choix.gainMax))} kamas au mieux. <button type="button" class="fam-lien" data-chercher="oui">Comparer d'autres prix</button></div>` : ''}`
    : `<div class="fam-etat">✏️ <strong>${choix.nbConfirmes} prix comparés sur ${Math.max(PRIX_CONFIRMES_MIN, choix.nbConfirmes + choix.candidats.length)}</strong> : il en reste ${choix.candidats.length} à saisir juste en dessous.${choix.possible ? ` <button type="button" class="secondary-btn" data-chercher="non">J'arrête là (${formatKamas(etat.resteAPayer)} kamas avec ces prix)</button>` : ''}</div>`}
      ${choix.nbConfirmes ? `<details class="fam-compares"><summary>Voir les ${choix.nbConfirmes} prix comparés</summary>
        <table class="fam-bilan-xp"><thead><tr><th>Du moins cher au plus cher</th><th>Prix des ${LOT}</th><th>Pour 1 000 XP</th></tr></thead><tbody>
        ${[...choix.confirmes].sort((a, b) => a.coutXp - b.coutXp).map((r) => `<tr class="${plan.lignes.some((l) => l.ressource.nom === r.nom) ? 'fait' : ''}"><td>${escapeHtml(r.nom)}</td><td><button type="button" class="fam-lien" data-prix="${escapeHtml(r.nom)}" title="Corriger ce prix">${formatKamas(r.prixLot)} ✎</button></td><td>${formatKamas(Math.round(r.coutXp * 1000))}</td></tr>`).join('')}
        </tbody></table></details>` : ''}
    </div>
    <div id="fam-candidats"></div>
    <div id="fam-guide-lignes"></div>
    <div id="fam-guide-decouvrir"></div>
    <div class="fam-guide-section" id="fam-guide-etapes"></div>
  </div>`;

  $$('[data-chercher]', root).forEach((btn) => btn.addEventListener('click', () => upsertAchat(achat.id, { chercherMoinsCher: btn.dataset.chercher === 'oui' })));
  renderReserve($('#fam-reserve', root), achat, dejaAcheteEntries, acquis, besoinTotal);

  renderCandidats($('#fam-candidats', root), choix, plan);
  $$('[data-prix]', root).forEach((btn) => btn.addEventListener('click', () => corrigerPrix(resByNom.get(btn.dataset.prix))));

  const lignesRoot = $('#fam-guide-lignes', root);
  plan.lignes.filter((l) => choix.arrete || l.achetee).forEach((ligne) => {
    const r = resByNom.get(ligne.ressource.nom);
    const maxLot = op ? prixMaxLot(op.prixMaxParXp, r.xp, r.lot) : null;
    const dejaAchete = (achat.acquisPartiel || {})[r.nom] || 0;
    if (ligne.achetee) {
      const achetee = h(`<div class="fam-guide-line fam-line-achetee">
        <div class="fam-guide-line-header">
          <span class="fam-guide-line-name">${escapeHtml(r.nom)}</span>
          <span class="badge fam-badge-achete">✓ Acheté</span>
        </div>
        <div class="fam-guide-line-achat">
          <span>${ligne.quantite + dejaAchete} acheté(s), rien à faire</span>
          <button type="button" class="fam-btn-annuler-achat">Annuler</button>
        </div>
      </div>`);
      $('.fam-btn-annuler-achat', achetee).addEventListener('click', () => marquerAchetee(achat, ligne, false));
      lignesRoot.appendChild(achetee);
      return;
    }
    const row = h(`<div class="fam-guide-line ${r.confirmed ? 'fam-line-ok' : ''}">
      <div class="fam-guide-line-header">
        <span class="fam-guide-line-name">${escapeHtml(r.nom)}</span>
        ${dejaAchete > 0 ? `<span class="badge fam-badge-deja-pris" title="Déjà acheté pour cette opération">+${dejaAchete} déjà pris</span>` : ''}
        <span class="badge ${r.confirmed ? 'fam-badge-confirme' : 'fam-badge-a-confirmer'}">${r.confirmed ? 'OK' : 'à confirmer'}</span>
      </div>
      <div class="fam-guide-line-info">${ligne.quantite} à acheter${dejaAchete > 0 ? ' en plus' : ''} (${ligne.lots} lot${ligne.lots > 1 ? 's' : ''} de ${r.lot})</div>
      <div class="fam-guide-line-price">
        <label>Prix des ${LOT} <input type="text" class="fam-prix-input" value="${r.prixLot ?? ''}"></label>
        <span class="fam-max-price">max ${maxLot != null ? formatKamas(maxLot) : '—'}</span>
      </div>
      <div class="fam-guide-line-actions">
        <button type="button" class="secondary-btn fam-btn-ok">Prix OK</button>
        <button type="button" class="cancel-btn fam-btn-indispo">Indisponible</button>
        <details class="fam-guide-line-more">
          <summary>⋯ Plus</summary>
          <div class="fam-guide-line-more-menu">
            <button type="button" class="secondary-btn fam-btn-stock">Il n'y en a que...</button>
            <button type="button" class="secondary-btn fam-btn-partiel">J'en ai déjà acheté...</button>
            <button type="button" class="secondary-btn fam-btn-copy">📋 Copier le nom</button>
          </div>
        </details>
      </div>
    </div>`);
    const menu = $('.fam-guide-line-more', row);
    const closeMenu = () => { menu.open = false; };
    const input = $('.fam-prix-input', row);
    const confirmerPrix = () => {
      const { valeur, erreur } = parsePrix(input.value);
      if (erreur) { alert(erreur); return; }
      updateRes(r.nom, { prixLot: valeur, lot: LOT, confirmedAt: new Date().toISOString() });
    };
    $('.fam-btn-ok', row).addEventListener('click', confirmerPrix);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmerPrix(); });
    $('.fam-btn-stock', row).addEventListener('click', () => {
      const s = prompt(`Combien de "${r.nom}" as-tu en stock ?`);
      if (s === null) return;
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) { alert('Quantité invalide'); return; }
      updateRes(r.nom, { stock: n, stockAt: new Date().toISOString() });
    });
    $('.fam-btn-indispo', row).addEventListener('click', () => {
      updateRes(r.nom, { indisponible: true, indisponibleAt: new Date().toISOString() });
    });
    $('.fam-btn-partiel', row).addEventListener('click', () => {
      const dejaActuel = (achat.acquisPartiel || {})[r.nom] || 0;
      const s = prompt(`Combien de "${r.nom}" as-tu déjà acheté AU TOTAL pour cette opération (déjà ${dejaActuel}) ?`, String(dejaActuel));
      if (s === null) return;
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) { alert('Quantité invalide'); return; }
      upsertAchat(achat.id, { acquisPartiel: { ...(achat.acquisPartiel || {}), [r.nom]: n } });
    });
    $('.fam-btn-copy', row).addEventListener('click', () => { navigator.clipboard?.writeText(r.nom); closeMenu(); });
    lignesRoot.appendChild(row);
  });

  if (!plan.complet) {
    const decouvrir = aDecouvrir(allRes(), op?.prixMaxParXp ?? 0);
    $('#fam-guide-decouvrir', root).innerHTML = `<p class="hint">Pas assez de ressources connues : essaie de repérer le prix de l'une de ces ressources sur l'HDV (prix max indiqué pour ${LOT}) :</p>
      <ul>${decouvrir.map((d) => `<li>${escapeHtml(d.nom)} — max ${formatKamas(d.prixMaxUnite * LOT)} les ${LOT}</li>`).join('')}</ul>`;
  }

  renderEtapes($('#fam-guide-etapes', root), achat, familier, plan, op, choix.arrete);
}

function renderEtapes(root, achat, familier, plan, op, prixOk) {
  if (!prixOk) { root.innerHTML = '<p class="fam-step-locked">3. Les étapes suivantes apparaîtront quand la saisie des prix sera terminée.</p>'; return; }

  if (!op || !op.rentable) {
    const texte = !op || op.benefice < 0
      ? `plus rentable du tout (bénéfice ${formatKamas(op?.benefice ?? 0)})`
      : `trop juste (marge ${(op.marge * 100).toFixed(1)}%, sous le minimum de ${MARGE_MIN * 100}%)`;
    root.innerHTML = `
      <div class="fam-step" style="border-color: var(--pas-rentable);">
        <h4 style="color: var(--pas-rentable);">⚠️ Avec les prix que tu viens de confirmer, cette opération n'est ${texte}.</h4>
        <p class="hint">Mieux vaut ne pas acheter la nourriture dans ces conditions. Tu peux revenir corriger un prix au-dessus, ou continuer quand même si tu as une bonne raison.</p>
        <button type="button" class="cancel-btn" id="fam-continuer-quand-meme">Continuer quand même</button>
      </div>`;
    $('#fam-continuer-quand-meme', root).addEventListener('click', () => renderEtapesSteps(root, achat, familier, plan, op));
    return;
  }

  renderEtapesSteps(root, achat, familier, plan, op);
}

function renderEtapesSteps(root, achat, familier, plan, op) {
  const disponibles = totalAchete(achat);
  plan.lignes.filter((l) => !l.achetee).forEach((l) => { disponibles[l.ressource.nom] = (disponibles[l.ressource.nom] || 0) + l.quantite; });
  const aDonner = repas(achat.niveauAchat, achat.niveauCible, disponibles, new Map(allRes().map((r) => [r.nom, r])), xpNiveaux());
  const donnee = Object.fromEntries(aDonner.lignes.map((l) => [l.nom, l.quantite]));
  const surplus = Object.entries(disponibles).map(([nom, qte]) => [nom, qte - (donnee[nom] || 0)]).filter(([, qte]) => qte > 0);
  root.innerHTML = `
    <div class="fam-step">
      <h4>1. Acheter la nourriture</h4>
      ${plan.lignes.map((l) => {
        const dejaAchete = (achat.acquisPartiel || {})[l.ressource.nom] || 0;
        return `<div class="fam-step-check ${l.achetee ? 'fam-step-check-fait' : ''}"><label>
          <input type="checkbox" data-nom="${escapeHtml(l.ressource.nom)}" ${l.achetee ? 'checked' : ''}>
          <span class="fam-step-check-text">
            <span><strong>${escapeHtml(l.ressource.nom)}</strong>${dejaAchete > 0 && !l.achetee ? ` <span class="badge fam-badge-deja-pris">${dejaAchete} déjà pris</span>` : ''}</span>
            <span class="hint">${l.achetee ? `✓ ${l.quantite + dejaAchete} acheté(s)` : `${dejaAchete > 0 ? 'Encore ' : ''}${l.quantite} à acheter : ${l.lots} lot${l.lots > 1 ? 's' : ''} de ${l.ressource.lot} à ${formatKamas(l.ressource.prixLot)} = ${formatKamas(l.cout)}`}</span>
          </span></label></div>`;
      }).join('')}
    </div>
    <div class="fam-step">
      <h4>2. Acheter le familier (après la nourriture)</h4>
      ${op.prixFamilier === GRATUIT ? '<p>Tu l\'as déjà : rien à acheter, coche la case.</p>' : `<p>Prends le niveau ${achat.niveauAchat} <strong>le moins cher</strong> (${formatKamas(op.prixFamilier)} d'après tes prix).</p>
      <p class="hint">Si le prix a monté : au-dessus de ${formatKamas(op.prixMaxFamilier)}, n'achète pas, ce ne serait plus assez rentable.</p>`}
      <label class="checkbox-field"><input type="checkbox" id="fam-fam-achete" ${achat.familierAchete ? 'checked' : ''}> Familier acheté</label>
    </div>
    <div class="fam-step">
      <h4>3. Le nourrir jusqu'au niveau ${achat.niveauCible}</h4>
      ${achat.nourriFait ? '' : `<p class="hint">Donne exactement ces quantités, dans cet ordre, chacune en une seule fois. Vérifie le niveau annoncé par le jeu avant de valider.</p>
      <ol class="fam-repas">${aDonner.lignes.map((l) => `<li><strong>${l.quantite} × ${escapeHtml(l.nom)}</strong> → niveau ${l.niveau}</li>`).join('')}</ol>
      ${surplus.length ? `<p class="hint">À garder pour un autre familier : ${surplus.map(([nom, qte]) => `${escapeHtml(nom)} × ${qte}`).join(', ')}.</p>` : ''}`}
      <label class="checkbox-field"><input type="checkbox" id="fam-nourri-fait" ${achat.nourriFait ? 'checked' : ''}> Nourrissage terminé</label>
    </div>
    <div class="fam-step">
      <h4>4. Le vendre</h4>
      <p>Prix conseillé ${formatKamas(op.vente)} — plancher ${formatKamas(op.prixPlancher)} (en dessous, tu perds de l'argent).</p>
      <button type="button" class="primary-btn" id="fam-enregistrer-vente">C'est fait, je l'ai mis en vente</button>
    </div>
  `;

  $$('input[type="checkbox"][data-nom]', root).forEach((cb) => cb.addEventListener('change', () => {
    marquerAchetee(achat, plan.lignes.find((l) => l.ressource.nom === cb.dataset.nom), cb.checked);
  }));
  $('#fam-fam-achete', root).addEventListener('change', (e) => upsertAchat(achat.id, { familierAchete: e.target.checked }));
  $('#fam-nourri-fait', root).addEventListener('change', (e) => upsertAchat(achat.id, { nourriFait: e.target.checked, nourritureDonnee: e.target.checked ? donnee : null }));
  $('#fam-enregistrer-vente', root).addEventListener('click', () => {
    upsertById(state.data.familiersVentes, uid(), {
      familierNom: familier.nom, niveau: achat.niveauCible, investi: op.investi,
      prixVentePrevu: op.vente, datePrevue: new Date().toISOString(), vendu: false,
    }, { createdAt: new Date().toISOString() });
    upsertById(state.data.familiersAchats, achat.id, { statut: 'termine', nourritureDonnee: achat.nourritureDonnee || donnee });
    scheduleSave();
    state.activeAchatId = null;
    saveUiState();
    switchView('ventes');
  });
}

// ======================================================================
// REPÉRAGE
// ======================================================================
function renderReperage() {
  $('#fam-seuil').textContent = formatKamas(seuil());

  $('#fam-reperage-serie').innerHTML = `<table><tbody>${aRenseigner(allFam()).map((f, i) => `
    <tr><td>${escapeHtml(f.nom)} <span class="hint">(priorité ${f.priorite})</span></td>
    <td><input type="text" class="fam-prixmoyen-input" data-nom="${escapeHtml(f.nom)}" data-idx="${i}" placeholder="prix moyen"></td></tr>
  `).join('')}</tbody></table>`;
  const inputs = $$('.fam-prixmoyen-input');
  inputs.forEach((input, i) => {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const { valeur, erreur } = parsePrix(input.value);
      if (erreur) { alert(erreur); return; }
      updateFamilierMeta(input.dataset.nom, { prixMoyen: valeur, releveLeAt: new Date().toISOString() });
      const next = inputs[i + 1];
      if (next) setTimeout(() => $(`.fam-prixmoyen-input[data-idx="${i + 1}"]`)?.focus(), 0);
    });
  });

  const seuilVal = seuil();
  // Niveau 0 et 100 par défaut (le cas le plus courant), mais modifiables : il n'y a pas
  // toujours un exemplaire en vente exactement au niveau 0 sur l'HDV à l'instant T.
  $('#fam-reperage-verif').innerHTML = `<table><tbody>${aVerifier(allFam(), seuilVal).map((f) => `
    <tr>
      <td>${escapeHtml(f.nom)} <span class="hint">(prix moyen ${formatKamas(f.prixMoyen)})</span></td>
      <td>Niveau <input type="number" class="fam-verif-niveau" data-nom="${escapeHtml(f.nom)}" data-slot="a" value="0" min="0" max="100" style="width:55px;">
          <input type="text" class="fam-verif-prix" data-nom="${escapeHtml(f.nom)}" data-slot="a" placeholder="prix le moins cher à ce niveau"></td>
      <td>Niveau <input type="number" class="fam-verif-niveau" data-nom="${escapeHtml(f.nom)}" data-slot="b" value="100" min="0" max="100" style="width:55px;">
          <input type="text" class="fam-verif-prix" data-nom="${escapeHtml(f.nom)}" data-slot="b" placeholder="prix le moins cher à ce niveau"></td>
      <td><button type="button" class="secondary-btn fam-verif-valider" data-nom="${escapeHtml(f.nom)}">Valider</button></td>
    </tr>
  `).join('')}</tbody></table>`;
  $$('.fam-verif-valider').forEach((btn) => btn.addEventListener('click', () => {
    const nom = btn.dataset.nom;
    const sel = (slot, cls) => $(`${cls}[data-nom="${CSS.escape(nom)}"][data-slot="${slot}"]`);
    const niveauA = Number(sel('a', '.fam-verif-niveau').value);
    const niveauB = Number(sel('b', '.fam-verif-niveau').value);
    const pA = parsePrix(sel('a', '.fam-verif-prix').value);
    const pB = parsePrix(sel('b', '.fam-verif-prix').value);
    if (pA.erreur || pB.erreur) { alert(pA.erreur || pB.erreur); return; }
    if (niveauA === niveauB) { alert('Les deux niveaux doivent être différents.'); return; }
    const familier = allFam().find((f) => f.nom === nom);
    setAnnonceNiveau(familier, niveauA, pA.valeur);
    setAnnonceNiveau(familier, niveauB, pB.valeur);
  }));
}

function setAnnonceNiveau(familier, niveau, prix) {
  const existante = familier.annonces.find((a) => a.niveau === niveau);
  if (existante) updateAnnonce(existante.id, familier.nom, { niveau, prix });
  else updateAnnonce(uid(), familier.nom, { niveau, prix });
}

$('#fam-collage-btn').addEventListener('click', () => {
  const { reconnues, nonReconnues } = parseCollage($('#fam-collage').value, allFam());
  reconnues.forEach(({ familier, prix }) => updateFamilierMeta(familier.nom, { prixMoyen: prix, releveLeAt: new Date().toISOString() }));
  $('#fam-collage-resultat').innerHTML = `<p class="hint">${reconnues.length} ligne(s) reconnue(s).</p>` +
    (nonReconnues.length ? `<p class="fam-stale">Non reconnues : ${nonReconnues.map(escapeHtml).join(' · ')}</p>` : '');
  $('#fam-collage').value = '';
});

// ======================================================================
// RESSOURCES
// ======================================================================
function renderRessources() {
  let liste = allRes();
  const f = state.resFilters;
  if (f.search) liste = liste.filter((r) => normalizeNom(r.nom).includes(normalizeNom(f.search)));
  if (f.type) liste = liste.filter((r) => normalizeNom(r.type).includes(normalizeNom(f.type)));
  if (f.niveauMin != null) liste = liste.filter((r) => (r.niveau ?? 0) >= f.niveauMin);
  if (f.sort === 'coutXp') liste.sort((a, b) => (a.coutXp ?? Infinity) - (b.coutXp ?? Infinity));
  else if (f.sort === 'niveau') liste.sort((a, b) => (a.niveau ?? 0) - (b.niveau ?? 0));
  else liste.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  $('#fam-res-count').textContent = `${liste.length} ressource(s) — ${Math.min(state.resPage, liste.length)} affichée(s)`;
  const page = liste.slice(0, state.resPage);
  $('#fam-res-body').innerHTML = page.map((r) => `
    <tr>
      <td>${escapeHtml(r.nom)}</td>
      <td>${escapeHtml(r.type)}</td>
      <td>${r.niveau ?? '—'}</td>
      <td><input type="text" class="fam-res-xp" data-nom="${escapeHtml(r.nom)}" value="${r.xp ?? ''}" placeholder="?" style="width:60px;"></td>
      <td><input type="text" class="fam-res-prix" data-nom="${escapeHtml(r.nom)}" value="${r.prixLot ?? ''}" style="width:90px;"></td>
      <td>${r.coutXp != null ? r.coutXp.toFixed(2) : '—'}</td>
      <td>${r.indisponible ? '🚫' : r.stock != null ? r.stock : '—'}</td>
      <td><button type="button" class="secondary-btn fam-res-save" data-nom="${escapeHtml(r.nom)}">💾</button></td>
    </tr>`).join('');

  $$('.fam-res-save').forEach((btn) => btn.addEventListener('click', () => {
    const nom = btn.dataset.nom;
    const row = btn.closest('tr');
    const xp = Number($('.fam-res-xp', row).value.replace(',', '.')) || null;
    const { valeur, erreur } = parsePrix($('.fam-res-prix', row).value);
    if (erreur) { alert(erreur); return; }
    updateRes(nom, { xp, lot: LOT, prixLot: valeur });
  }));
}

$('#fam-res-plus').addEventListener('click', () => { state.resPage += 50; renderRessources(); });

// ======================================================================
// VENTES
// ======================================================================
function renderVentes() {
  const ventes = state.data.familiersVentes;
  const now = Date.now();
  const nonVendues = ventes.filter((v) => !v.vendu);
  const totalGagne = ventes.filter((v) => v.vendu).reduce((s, v) => s + (v.prixReel * (1 - TAXE) - v.investi), 0);
  const totalImmobilise = nonVendues.reduce((s, v) => s + v.investi, 0);
  $('#fam-total-gagne').textContent = formatKamas(totalGagne);
  $('#fam-total-immobilise').textContent = formatKamas(totalImmobilise);

  const compteParFamilier = {};
  nonVendues.forEach((v) => { compteParFamilier[v.familierNom] = (compteParFamilier[v.familierNom] || 0) + 1; });

  $('#fam-ventes-body').innerHTML = ventes.map((v) => {
    const stale = !v.vendu && now - new Date(v.prixModifieAt || v.createdAt).getTime() > SALE_STALE_MS;
    const doublon = !v.vendu && compteParFamilier[v.familierNom] > 1;
    const gain = (v.vendu ? v.prixReel : v.prixVentePrevu) * (1 - TAXE) - v.investi;
    return `<tr>
      <td>${escapeHtml(v.familierNom)} ${doublon ? '<span class="badge no-data">2+ non vendus</span>' : ''}</td>
      <td>${v.niveau}</td>
      <td>${formatKamas(v.investi)}</td>
      <td>${v.vendu ? formatKamas(v.prixReel) : `<button type="button" class="fam-prix-vente" data-prix-vente="${v.id}" title="Modifier le prix de vente">${formatKamas(v.prixVentePrevu)} ✎</button>`}</td>
      <td>${new Date(v.createdAt).toLocaleDateString('fr-FR')} ${stale ? '<span class="fam-stale">revoir le prix (7j+)</span>' : ''}</td>
      <td>${v.vendu ? 'Vendu' : 'En vente'}</td>
      <td style="color:${gain >= 0 ? 'var(--rentable)' : 'var(--pas-rentable)'}">${formatKamas(Math.round(gain))}${v.vendu ? '' : ' <span class="hint">prévu</span>'}</td>
      <td>${v.vendu ? '' : `<button type="button" class="secondary-btn fam-vente-vendu" data-id="${v.id}">Il est vendu</button> `}<button type="button" class="cancel-btn fam-vente-suppr" data-id="${v.id}">Suppr.</button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="8" class="empty-state">Aucune vente enregistrée.</td></tr>';

  $$('#fam-ventes-body [data-prix-vente]').forEach((btn) => btn.addEventListener('click', () => modifierPrixVente(btn.dataset.prixVente)));
  $$('.fam-vente-vendu').forEach((btn) => btn.addEventListener('click', () => marquerVendu(btn.dataset.id)));
  $$('.fam-vente-suppr').forEach((btn) => btn.addEventListener('click', () => { if (confirm('Supprimer cette vente ?')) deleteVente(btn.dataset.id); }));
}

$('#fam-add-vente-btn').addEventListener('click', () => {
  const noms = allFam().map((f) => f.nom);
  showModal(`
    <h3>Nouvelle opération</h3>
    <label>Familier <input type="text" id="fam-v-nom" list="fam-v-noms"></label>
    <datalist id="fam-v-noms">${noms.map((n) => `<option value="${escapeHtml(n)}">`).join('')}</datalist>
    <label>Niveau <input type="number" id="fam-v-niveau" value="100"></label>
    <label>Somme investie <input type="text" id="fam-v-investi"></label>
    <label>Prix de vente prévu <input type="text" id="fam-v-prix"></label>
    <div class="modal-actions">
      <button type="button" class="cancel-btn" id="fam-v-annuler">Annuler</button>
      <button type="button" class="primary-btn" id="fam-v-valider">Enregistrer</button>
    </div>`);
  $('#fam-v-annuler').addEventListener('click', closeModal);
  $('#fam-v-valider').addEventListener('click', () => {
    const nom = $('#fam-v-nom').value.trim();
    const investi = parsePrix($('#fam-v-investi').value);
    const prixVente = parsePrix($('#fam-v-prix').value);
    if (!nom || investi.erreur || prixVente.erreur) { alert(investi.erreur || prixVente.erreur || 'Nom manquant'); return; }
    upsertVente(uid(), {
      familierNom: nom, niveau: Number($('#fam-v-niveau').value) || 0,
      investi: investi.valeur, prixVentePrevu: prixVente.valeur, vendu: false,
    }, { createdAt: new Date().toISOString() });
    closeModal();
  });
});

// ======================================================================
// Filtres (classement + ressources)
// ======================================================================
$('#fam-search').addEventListener('input', (e) => { state.filters.search = e.target.value; render(); });
$('#fam-filter-bonus').addEventListener('change', (e) => { state.filters.bonus = e.target.value; render(); });
$('#fam-filter-type').addEventListener('change', (e) => { state.filters.type = e.target.value; render(); });
$('#fam-filter-budget').addEventListener('input', (e) => {
  const { valeur } = parsePrix(e.target.value);
  state.filters.budget = e.target.value.trim() === '' ? null : (valeur ?? null);
  render();
});
$('#fam-filter-favoris').addEventListener('change', (e) => { state.filters.favoris = e.target.checked; render(); });

$('#fam-res-search').addEventListener('input', (e) => { state.resFilters.search = e.target.value; renderRessources(); });
$('#fam-res-type').addEventListener('input', (e) => { state.resFilters.type = e.target.value; renderRessources(); });
$('#fam-res-niveau-min').addEventListener('input', (e) => { state.resFilters.niveauMin = e.target.value === '' ? null : Number(e.target.value); renderRessources(); });
$('#fam-res-sort').addEventListener('change', (e) => { state.resFilters.sort = e.target.value; renderRessources(); });

// ======================================================================
// Export / import
// ======================================================================
$('#fam-export-btn').addEventListener('click', () => {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `familiers-sauvegarde-${stamp}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
});
$('#fam-import-btn').addEventListener('click', () => $('#fam-import-input').click());
$('#fam-import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const importee = JSON.parse(await file.text());
    ['familiersResOverrides', 'familiersAnnonceOverrides', 'familiersFamilierMeta', 'familiersAchats', 'familiersVentes'].forEach((k) => {
      if (Array.isArray(importee[k])) state.data[k] = importee[k];
    });
    scheduleSave();
    render();
    alert('Import terminé.');
  } catch (err) {
    alert("Fichier illisible : " + err.message);
  }
  e.target.value = '';
});

// ======================================================================
// render / init
// ======================================================================
function render() {
  if (state.view === 'classement') renderClassement();
  else if (state.view === 'reperage') renderReperage();
  else if (state.view === 'ressources') renderRessources();
  else if (state.view === 'ventes') renderVentes();
}

async function init() {
  const [catalogueRes, familiersData] = await Promise.all([
    fetch('data/catalogue-familiers.json').then((r) => r.json()),
    loadFamiliersData(supabaseClient),
  ]);
  state.catalogue = catalogueRes;
  if (familiersData.loadError) $('#fam-load-error').classList.remove('hidden');
  state.data = familiersData.data;
  state.data.deletedIds = state.data.deletedIds || [];

  const saved = loadUiState();
  if (saved.activeAchatId) {
    const achat = state.data.familiersAchats.find((a) => a.id === saved.activeAchatId && a.statut !== 'termine');
    if (achat) {
      state.activeAchatId = achat.id;
      state.selectedFamilierNom = achat.familierNom;
    }
  } else if (saved.selectedFamilierNom) {
    state.selectedFamilierNom = saved.selectedFamilierNom;
  }

  render();
  document.body.classList.remove('loading');
}

init();
