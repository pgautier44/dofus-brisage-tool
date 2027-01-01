// Outil de suivi de rentabilité du brisage - données partagées via Supabase (Postgres),
// pour être accessibles depuis plusieurs appareils avec le même lien.

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Bumped on every deploy, in lockstep with the ?v= cache-busting suffix on index.html's
// style.css/app.js tags. An onglet left open across a deploy keeps running this exact
// (now stale) copy of app.js in memory — reloading index.html doesn't help an already-open
// tab. checkForNewVersion() periodically compares this against version.txt (never cached)
// to nudge a stale tab to reload onto the latest code (new features/fixes) — it no longer
// blocks saving while stale (see doSaveData()'s comment: that caused its own, worse data
// loss on 2026-11-12). The actual safety net against a stale tab clobbering data is
// mergeStateForSave(), not this version check.
const APP_VERSION = '20270102a';

async function isVersionStale() {
  try {
    const res = await fetch(`version.txt?_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const remoteVersion = (await res.text()).trim();
    return !!(remoteVersion && remoteVersion !== APP_VERSION);
  } catch (e) {
    // Pas de réseau / page hors-ligne : impossible de savoir, mais on ne bloque pas pour
    // autant — saveData() échouera de toute façon si le réseau est indisponible, et gère
    // déjà ce cas avec son propre message.
    return false;
  }
}

// Un rechargement sans prévenir perdrait un formulaire en cours de remplissage (nom/prix
// pas encore validé) — on ne recharge donc automatiquement que quand rien de tel n'est
// ouvert. Sinon on retente au prochain passage (toutes les 5 min) ; ça ne coûte rien
// d'attendre, puisque les sauvegardes continuent de fonctionner normalement entre-temps.
function hasOpenEditingUI() {
  if (document.querySelectorAll('.panel:not(.hidden)').length > 0) return true;
  if (document.querySelectorAll(
    '.add-jewel-sale-holder, .edit-jewel-holder, .edit-jewel-sale-holder'
  ).length > 0) return true;
  const modal = document.getElementById('modal-overlay');
  if (modal && !modal.classList.contains('hidden')) return true;
  return false;
}

const AUTO_RELOAD_ATTEMPTED_KEY = 'dofusBrisageAutoReloadAttempted';

async function checkForNewVersion() {
  if (!(await isVersionStale())) {
    // À jour : si un rechargement automatique avait déjà été tenté pour un épisode de
    // péremption précédent, on réarme la protection pour le prochain déploiement.
    try { sessionStorage.removeItem(AUTO_RELOAD_ATTEMPTED_KEY); } catch (e) { /* tant pis */ }
    return;
  }

  document.getElementById('update-available-banner').classList.remove('hidden');

  if (hasOpenEditingUI()) return;

  // Protection anti-boucle : si un rechargement automatique a déjà été tenté pendant cet
  // épisode de péremption et que ça n'a pas suffi (version.txt et app.js désynchronisés,
  // ce qui ne devrait jamais arriver en déploiement normal), on arrête d'insister — mieux
  // vaut laisser le bandeau affiché (et saveData() bloqué) que recharger en boucle.
  let alreadyAttempted = false;
  try { alreadyAttempted = sessionStorage.getItem(AUTO_RELOAD_ATTEMPTED_KEY) === '1'; } catch (e) { /* tant pis */ }
  if (alreadyAttempted) return;

  try {
    sessionStorage.setItem(AUTO_RELOAD_ATTEMPTED_KEY, '1');
    const activeTab = document.querySelector('.tab-btn.active');
    if (activeTab) sessionStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab.dataset.tab);
  } catch (e) { /* tant pis */ }
  window.location.reload();
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchRemoteData() {
  return supabaseClient.from('app_state').select('data').eq('id', 'default').single();
}

async function loadData() {
  let { data, error } = await fetchRemoteData();

  if (error) {
    // A fresh page load can race the browser's network stack — retry once before giving up.
    await sleep(800);
    ({ data, error } = await fetchRemoteData());
  }

  if (error) {
    console.error('Impossible de charger les données', error);
    showAlert("Impossible de charger les données depuis le serveur. Vérifie ta connexion internet puis clique sur 'Actualiser'.");
    return { runeTypes: [], runeCategories: [], items: [], attempts: [], sculptorItems: [], sculptorAttempts: [], forgeronItems: [], forgeronAttempts: [], jewels: [], jewelSales: [], sculptoItems: [], sculptoSales: [], brisageItems: [], runeTransItems: [], runeTransSales: [], tailleurItems: [], tailleurSales: [], alchimisteItems: [], alchimisteSales: [], faconneurItems: [], faconneurSales: [], faconneurTitiItems: [], faconneurTitiSales: [], deletedIds: [], jewelryLastWindow: { min: null, max: null }, sculptoLastWindow: { min: null, max: null }, runeTransLastWindow: { min: null, max: null }, tailleurLastWindow: { min: null, max: null }, alchimisteLastWindow: { min: null, max: null }, faconneurLastWindow: { min: null, max: null }, faconneurTitiLastWindow: { min: null, max: null } };
  }

  const d = data.data || {};
  return {
    // runeTypes/runeCategories: the "Types de runes" page that used these was removed,
    // but keep reading them back so a save doesn't erase that leftover data.
    runeTypes: d.runeTypes || [],
    runeCategories: d.runeCategories || [],
    // items/attempts: the "Rune Pa" page that used these was removed, but keep reading
    // them back so a save doesn't erase that leftover data.
    items: d.items || [],
    attempts: d.attempts || [],
    // sculptorItems/sculptorAttempts/forgeronItems/forgeronAttempts: those pages were
    // removed, but keep reading these back so a save doesn't erase that leftover data.
    sculptorItems: d.sculptorItems || [],
    sculptorAttempts: d.sculptorAttempts || [],
    forgeronItems: d.forgeronItems || [],
    forgeronAttempts: d.forgeronAttempts || [],
    jewels: d.jewels || [],
    jewelSales: d.jewelSales || [],
    sculptoItems: d.sculptoItems || [],
    sculptoSales: d.sculptoSales || [],
    brisageItems: d.brisageItems || [],
    runeTransItems: d.runeTransItems || [],
    runeTransSales: d.runeTransSales || [],
    tailleurItems: d.tailleurItems || [],
    tailleurSales: d.tailleurSales || [],
    alchimisteItems: d.alchimisteItems || [],
    alchimisteSales: d.alchimisteSales || [],
    faconneurItems: d.faconneurItems || [],
    faconneurSales: d.faconneurSales || [],
    faconneurTitiItems: d.faconneurTitiItems || [],
    faconneurTitiSales: d.faconneurTitiSales || [],
    // deletedIds: tombstones for deleted items/sales, so that a save from a browser tab
    // that is still holding a stale (pre-deletion) copy never resurrects them — see
    // mergeStateForSave().
    deletedIds: d.deletedIds || [],
    jewelryLastWindow: d.jewelryLastWindow || { min: null, max: null },
    sculptoLastWindow: d.sculptoLastWindow || { min: null, max: null },
    runeTransLastWindow: d.runeTransLastWindow || { min: null, max: null },
    tailleurLastWindow: d.tailleurLastWindow || { min: null, max: null },
    alchimisteLastWindow: d.alchimisteLastWindow || { min: null, max: null },
    faconneurLastWindow: d.faconneurLastWindow || { min: null, max: null },
    faconneurTitiLastWindow: d.faconneurTitiLastWindow || { min: null, max: null },
  };
}

// Chaque sauvegarde envoie TOUT state.data d'un coup (la ligne Supabase est un blob JSON
// unique). Si on écrivait bêtement state.data tel quel, un onglet resté ouvert avec des
// données périmées (un autre onglet/appareil ayant ajouté des choses depuis) écraserait
// silencieusement ces ajouts à la prochaine sauvegarde — c'est la cause d'une grosse perte
// de données constatée le 2026-10-08. mergeStateForSave() fusionne donc toujours avec la
// version la plus fraîche du serveur juste avant d'écrire : pour chaque tableau (objets,
// achats...), on garde tout ce qui existe des deux côtés (par id), sauf les ids marqués
// supprimés dans deletedIds (sinon une suppression ne "tiendrait" jamais face à un onglet
// périmé qui a encore l'élément).
function mergeStateForSave(localData, remoteData) {
  const remote = remoteData || {};
  const deletedIds = new Set([...(localData.deletedIds || []), ...(remote.deletedIds || [])]);

  const merged = {};
  const keys = new Set([...Object.keys(localData), ...Object.keys(remote)]);
  keys.forEach((key) => {
    if (key === 'deletedIds') return;
    const localVal = localData[key];
    const remoteVal = remote[key];
    if (Array.isArray(localVal) && Array.isArray(remoteVal)) {
      merged[key] = mergeById(localVal, remoteVal).filter((x) => !x.id || !deletedIds.has(x.id));
    } else if (localVal !== undefined) {
      merged[key] = localVal;
    } else {
      merged[key] = remoteVal;
    }
  });
  merged.deletedIds = [...deletedIds];
  return merged;
}

// Enregistre qu'un ou plusieurs ids ont été supprimés, pour que mergeStateForSave() ne
// les ramène jamais depuis un onglet périmé. À appeler AVANT de retirer l'élément de son
// tableau.
function markDeleted(ids) {
  if (!state.data.deletedIds) state.data.deletedIds = [];
  (Array.isArray(ids) ? ids : [ids]).forEach((id) => {
    if (id && !state.data.deletedIds.includes(id)) state.data.deletedIds.push(id);
  });
}

// Filet de sécurité indépendant du serveur : une copie de state.data est gardée dans CE
// navigateur à chaque tentative de sauvegarde, avant même d'essayer d'écrire sur Supabase.
// Si un futur bug empêche l'écriture serveur (réseau, bug de fusion, etc.), les données
// saisies restent donc récupérables depuis ce navigateur plutôt que perdues avec l'onglet —
// voir checkLocalMirror() qui propose de la fusionner si elle diffère au chargement suivant.
const LOCAL_MIRROR_KEY = 'dofusBrisageLocalMirror';

function saveLocalMirror() {
  try {
    localStorage.setItem(LOCAL_MIRROR_KEY, JSON.stringify({ data: state.data, savedAt: new Date().toISOString() }));
  } catch (e) {
    // quota dépassé / navigation privée : tant pis, c'est une protection en plus parmi
    // d'autres (fusion serveur, export manuel), pas la seule.
  }
}

function readLocalMirror() {
  try {
    const raw = localStorage.getItem(LOCAL_MIRROR_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// Les sauvegardes sont mises en file pour qu'une sauvegarde ne démarre jamais sa fusion
// avant que la précédente (dans cet onglet) ait fini d'écrire state.data.
let saveChain = Promise.resolve();

function saveData() {
  saveLocalMirror();
  const chain = saveChain.then(doSaveData);
  saveChain = chain.catch(() => {});
  return chain;
}

async function doSaveData() {
  // On a bloqué ici, dur, toute sauvegarde périmée entre le 2026-11-02 et le 2026-11-12.
  // Erreur : mergeStateForSave() fusionne déjà SANS RISQUE (ajouts/suppressions du serveur
  // préservés, modifications locales conservées) dès qu'un onglet connaît toutes les clés
  // actuelles — ce qui est le cas de tout onglet chargé depuis le correctif du 2026-10-08,
  // bien avant que la péremption ait quoi que ce soit à voir. Bloquer quand même a fini par
  // perdre plusieurs JOURS de saisie en silence chez un onglet resté ouvert et périmé (la
  // seule alerte visible était un popup ponctuel, facile à fermer sans réaliser que PLUS
  // RIEN ne s'enregistrerait ensuite) — un dégât bien pire que celui qu'on voulait éviter.
  // On se contente donc à nouveau de signaler qu'une version plus récente existe (bandeau),
  // sans empêcher la fusion/écriture d'avoir lieu.
  if (await isVersionStale()) {
    document.getElementById('update-available-banner').classList.remove('hidden');
  }

  const { data: remoteRow, error: fetchError } = await fetchRemoteData();
  if (fetchError || !remoteRow) {
    // Sans la version du serveur, écrire effacerait ce que cet onglet ne connaît pas.
    console.error('Impossible de relire les données avant de sauvegarder', fetchError);
    showAlert("Erreur : impossible d'enregistrer les données sur le serveur. Vérifie ta connexion internet — ce changement n'a pas été sauvegardé.");
    return;
  }
  state.data = mergeStateForSave(state.data, remoteRow.data);

  const { error } = await supabaseClient
    .from('app_state')
    .update({ data: state.data, updated_at: new Date().toISOString() })
    .eq('id', 'default');

  if (error) {
    console.error('Impossible de sauvegarder les données', error);
    showAlert("Erreur : impossible d'enregistrer les données sur le serveur. Vérifie ta connexion internet — ce changement n'a pas été sauvegardé.");
    return;
  }

  // La fusion ci-dessus a pu enrichir state.data (ajouts côté serveur) : on rafraîchit la
  // copie locale pour qu'elle reflète ce qui vient d'être confirmé écrit avec succès.
  saveLocalMirror();
}

// ---------- Custom modal (native confirm/alert are unreliable in sandboxed embeds) ----------

function showModal({ message, confirmLabel, cancelLabel, danger = false }) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('modal-overlay');
    const msgEl = document.getElementById('modal-message');
    const cancelBtn = document.getElementById('modal-cancel-btn');
    const confirmBtn = document.getElementById('modal-confirm-btn');

    msgEl.textContent = message;
    confirmBtn.textContent = confirmLabel;
    confirmBtn.classList.toggle('danger-btn', danger);
    cancelBtn.hidden = !cancelLabel;
    if (cancelLabel) cancelBtn.textContent = cancelLabel;
    overlay.classList.remove('hidden');

    function cleanup(result) {
      overlay.classList.add('hidden');
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      overlay.removeEventListener('click', onOverlayClick);
      resolve(result);
    }
    function onConfirm() { cleanup(true); }
    function onCancel() { cleanup(false); }
    function onOverlayClick(e) { if (e.target === overlay) cleanup(false); }

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    overlay.addEventListener('click', onOverlayClick);
    confirmBtn.focus();
  });
}

function showConfirm(message, { danger = false } = {}) {
  return showModal({ message, confirmLabel: 'Confirmer', cancelLabel: 'Annuler', danger });
}

function showAlert(message) {
  return showModal({ message, confirmLabel: 'OK', cancelLabel: null });
}

const state = {
  // runeTypes/runeCategories (Types de runes), items/attempts (Rune Pa), and
  // sculptorItems/sculptorAttempts/forgeronItems/forgeronAttempts are kept here (even
  // though those pages were removed) so a save never strips that data out of the
  // shared Supabase row — loadData() still reads them back in on every load.
  data: { runeTypes: [], runeCategories: [], items: [], attempts: [], sculptorItems: [], sculptorAttempts: [], forgeronItems: [], forgeronAttempts: [], jewels: [], jewelSales: [], sculptoItems: [], sculptoSales: [], brisageItems: [], runeTransItems: [], runeTransSales: [], tailleurItems: [], tailleurSales: [], alchimisteItems: [], alchimisteSales: [], faconneurItems: [], faconneurSales: [], faconneurTitiItems: [], faconneurTitiSales: [], deletedIds: [], jewelryLastWindow: { min: null, max: null }, sculptoLastWindow: { min: null, max: null }, runeTransLastWindow: { min: null, max: null }, tailleurLastWindow: { min: null, max: null }, alchimisteLastWindow: { min: null, max: null }, faconneurLastWindow: { min: null, max: null }, faconneurTitiLastWindow: { min: null, max: null } },
  jewelrySort: { column: 'avgRatio', direction: 'desc' },
  openJewelDetailId: null,
  jewelrySearchQuery: '',
  jewelryFoldNonProfitable: true,
  jewelryFoldArchived: true,
  jewelryOpportunityFirst: false,
  sculptoSort: { column: 'avgRatio', direction: 'desc' },
  openSculptoDetailId: null,
  sculptoSearchQuery: '',
  sculptoFoldNonProfitable: true,
  sculptoFoldArchived: true,
  sculptoOpportunityFirst: false,
  runeTransSort: { column: 'avgRatio', direction: 'desc' },
  openRuneTransDetailId: null,
  runeTransSearchQuery: '',
  runeTransFoldNonProfitable: true,
  runeTransFoldArchived: true,
  runeTransOpportunityFirst: false,
  tailleurSort: { column: 'avgRatio', direction: 'desc' },
  openTailleurDetailId: null,
  tailleurSearchQuery: '',
  tailleurFoldNonProfitable: true,
  tailleurFoldArchived: true,
  tailleurOpportunityFirst: false,
  alchimisteSort: { column: 'avgRatio', direction: 'desc' },
  openAlchimisteDetailId: null,
  alchimisteSearchQuery: '',
  alchimisteFoldNonProfitable: true,
  alchimisteFoldArchived: true,
  alchimisteOpportunityFirst: false,
  faconneurSort: { column: 'avgRatio', direction: 'desc' },
  openFaconneurDetailId: null,
  faconneurSearchQuery: '',
  faconneurFoldNonProfitable: true,
  faconneurFoldArchived: true,
  faconneurOpportunityFirst: false,
  faconneurLetterFolds: {},
  faconneurTitiSort: { column: 'avgRatio', direction: 'desc' },
  openFaconneurTitiDetailId: null,
  faconneurTitiSearchQuery: '',
  faconneurTitiFoldNonProfitable: true,
  faconneurTitiFoldArchived: true,
  faconneurTitiOpportunityFirst: false,
  faconneurTitiLetterFolds: {},
  brisageSort: { column: 'name', direction: 'asc' },
  brisageSearchQuery: '',
};

function todayISODate() {
  return new Date().toISOString().slice(0, 10);
}

// Horodatage complet (pas juste la date) pour pouvoir trier plusieurs modifications
// faites le même jour dans le bon ordre.
function touchUpdatedAt(obj) {
  obj.updatedAt = new Date().toISOString();
}

function formatDate(iso) {
  return iso ? new Date(iso).toLocaleDateString('fr-FR') : '—';
}

// Pages (Bijoutier/Joaillo, Sculpteur, Rune trans, Tailleur, Alchimiste, Façonneur,
// Façonneur Titi) qui ont la case "Craft trop cher ?" — pas Brisage, qui a sa propre case
// "Toujours rentable" (concept différent).
const CRAFT_TOO_EXPENSIVE_ITEM_KEYS = [
  'jewels', 'sculptoItems', 'runeTransItems', 'tailleurItems',
  'alchimisteItems', 'faconneurItems', 'faconneurTitiItems',
];
const CRAFT_TOO_EXPENSIVE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

// La case "Craft trop cher ?" se décoche toute seule 7 jours après avoir été cochée (le
// prix du craft a de bonnes chances d'avoir rebougé depuis) — à appeler avant un rendu et
// périodiquement, sans jamais attendre que l'utilisateur rouvre la page manuellement.
function expireCraftTooExpensiveFlags() {
  const now = Date.now();
  let changed = false;
  CRAFT_TOO_EXPENSIVE_ITEM_KEYS.forEach((key) => {
    (state.data[key] || []).forEach((item) => {
      if (!item.craftTooExpensive) return;
      if (!item.craftTooExpensiveSetAt) {
        // Cochée avant l'existence de cette fonctionnalité : le compte à rebours de 7
        // jours démarre maintenant plutôt que de rester coché indéfiniment.
        item.craftTooExpensiveSetAt = new Date().toISOString();
        changed = true;
        return;
      }
      if (now - new Date(item.craftTooExpensiveSetAt).getTime() >= CRAFT_TOO_EXPENSIVE_EXPIRY_MS) {
        item.craftTooExpensive = false;
        item.craftTooExpensiveSetAt = null;
        touchUpdatedAt(item);
        changed = true;
      }
    });
  });
  return changed;
}

// Texte du compte à rebours affiché dans le tooltip de la case "Craft trop cher ?" —
// jours restants réels avant décochage auto, pas juste un rappel statique de la règle.
function formatExpiryCountdown(setAtIso) {
  const expiresAt = new Date(setAtIso).getTime() + CRAFT_TOO_EXPENSIVE_EXPIRY_MS;
  const daysLeft = Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000));
  if (daysLeft <= 0) return "aujourd'hui";
  if (daysLeft === 1) return 'dans 1 jour';
  return `le ${formatDate(new Date(expiresAt).toISOString())} (dans ${daysLeft} jours)`;
}

function formatKamas(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Math.round(n).toLocaleString('fr-FR');
}

function formatPercent(n, decimals = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return n.toFixed(decimals) + ' %';
}

// ---------- Tabs ----------

const ACTIVE_TAB_STORAGE_KEY = 'dofusBrisageActiveTab';

function switchToTab(tab) {
  const targetBtn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
  if (!targetBtn) return;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const isActive = b === targetBtn;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', String(isActive));
  });
  document.querySelectorAll('[data-tab-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.tabPanel !== tab);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    switchToTab(tab);
    try { sessionStorage.setItem(ACTIVE_TAB_STORAGE_KEY, tab); } catch (e) { /* stockage indisponible, tant pis */ }
  });
});

document.querySelectorAll('[data-cancel]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    document.getElementById(e.target.dataset.cancel).classList.add('hidden');
  });
});

function updateSortHeadersGeneric(tableId, sort) {
  document.querySelectorAll(`#${tableId} th[data-sort]`).forEach((th) => {
    th.classList.remove('sorted');
    th.removeAttribute('data-arrow');
    if (th.dataset.sort === sort.column) {
      th.classList.add('sorted');
      th.setAttribute('data-arrow', sort.direction === 'asc' ? '▲' : '▼');
    }
  });
}

function insertInlineForm(form, { afterRowSelector, holderClass, colspan, focusSelector }) {
  const row = document.querySelector(afterRowSelector);
  const holder = document.createElement('tr');
  holder.className = holderClass;
  const td = document.createElement('td');
  td.colSpan = colspan;
  td.appendChild(form);
  holder.appendChild(td);
  row.after(holder);

  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  form.querySelector(focusSelector).focus();
}

function closeInlineForms() {
  document.querySelectorAll(
    '.add-jewel-sale-holder, .edit-jewel-holder, .edit-jewel-sale-holder'
  ).forEach((el) => el.remove());
}

// ---------- Flip pages (buy → list → sell tracking: Bijoutier/Joaillo, Sculpteur/Sculto, Rune trans) ----------

function classifyFlipRatio(ratio) {
  if (ratio === null || ratio === undefined) return { label: 'Pas assez de données', cls: 'no-data' };
  if (ratio >= 1) return { label: 'Rentable', cls: 'rentable' };
  return { label: 'Pas rentable', cls: 'pas-rentable' };
}

// Tout est vendu (rien actuellement en vente) et le rendement est positif : bon candidat
// pour relancer un achat/craft.
function isOpportunityStats(stats) {
  return stats.count > 0 && stats.soldCount === stats.count && stats.avgRatio !== null && stats.avgRatio >= 1;
}

// Première lettre d'un nom, accents ramenés à leur lettre de base (ex: "Écharpe" -> "E"),
// '#' pour tout ce qui ne commence pas par une lettre (ou un nom vide).
function firstLetterKey(name) {
  const trimmed = (name || '').trim();
  if (!trimmed) return '#';
  const ch = trimmed.charAt(0).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return /^[A-Z]$/.test(ch) ? ch : '#';
}

function groupRowsByLetter(rowsToGroup) {
  const groups = new Map();
  rowsToGroup.forEach((row) => {
    const letter = firstLetterKey(row.item.name);
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(row);
  });
  const letters = [...groups.keys()].sort((a, b) => {
    if (a === '#') return 1;
    if (b === '#') return -1;
    return a.localeCompare(b, 'fr');
  });
  return letters.map((letter) => ({ letter, rows: groups.get(letter) }));
}

function createFlipPage(cfg) {
  function items() { return state.data[cfg.itemsKey]; }
  function sales() { return state.data[cfg.salesKey]; }

  function getSalesForItem(itemId) {
    return sales().filter((s) => s.jewelId === itemId);
  }

  function saleIsSold(sale) {
    return sale.salePrice !== null && sale.salePrice !== undefined && !!sale.saleDate;
  }

  function saleDelay(sale) {
    if (!saleIsSold(sale)) return null;
    const ms = new Date(sale.saleDate) - new Date(sale.listedDate);
    return Math.round(ms / 86400000);
  }

  function saleGain(sale) {
    if (!saleIsSold(sale)) return null;
    return sale.salePrice - sale.purchasePrice;
  }

  function computeItemStats(item) {
    const itemSales = getSalesForItem(item.id);
    const count = itemSales.length;
    const soldSales = itemSales.filter(saleIsSold);
    const soldCount = soldSales.length;

    let avgPurchasePrice = null;
    let totalGain = null;
    let avgRatio = null;

    if (count > 0) {
      if (cfg.showQuantity) {
        // Chaque achat est une série de plusieurs unités (quantité + prix total) : le
        // "prix d'achat" affiché est donc le prix unitaire moyen, pondéré par quantité.
        const totalQty = itemSales.reduce((s, e) => s + (e.quantity || 1), 0);
        const totalCost = itemSales.reduce((s, e) => s + e.purchasePrice, 0);
        avgPurchasePrice = totalQty > 0 ? totalCost / totalQty : null;
      } else {
        avgPurchasePrice = itemSales.reduce((s, e) => s + e.purchasePrice, 0) / count;
      }
    }
    if (soldCount > 0) {
      const totalPurchase = soldSales.reduce((s, e) => s + e.purchasePrice, 0);
      const totalSale = soldSales.reduce((s, e) => s + e.salePrice, 0);
      totalGain = totalSale - totalPurchase;
      avgRatio = totalPurchase > 0 ? totalSale / totalPurchase : null;
    }

    return { count, soldCount, avgPurchasePrice, totalGain, avgRatio };
  }

  // "Dernière fenêtre testée" — a manually-entered level min/max, purely a note to self
  // about which level window on the market was last checked. Not derived from anything.
  function syncLastWindowInputs() {
    if (!cfg.lastWindowKey) return;
    const current = state.data[cfg.lastWindowKey] || {};
    const minInput = document.getElementById(cfg.levelMinInputId);
    const maxInput = document.getElementById(cfg.levelMaxInputId);
    if (document.activeElement !== minInput) minInput.value = current.min ?? '';
    if (document.activeElement !== maxInput) maxInput.value = current.max ?? '';
  }

  if (cfg.lastWindowKey) {
    const minInput = document.getElementById(cfg.levelMinInputId);
    const maxInput = document.getElementById(cfg.levelMaxInputId);
    const saveWindow = () => {
      state.data[cfg.lastWindowKey] = {
        min: minInput.value === '' ? null : Number(minInput.value),
        max: maxInput.value === '' ? null : Number(maxInput.value),
      };
      saveData();
    };
    minInput.addEventListener('change', saveWindow);
    maxInput.addEventListener('change', saveWindow);
  }

  document.getElementById(cfg.showAddItemBtnId).addEventListener('click', () => {
    document.getElementById(cfg.addItemFormId).classList.toggle('hidden');
  });

  if (cfg.opportunityFirstKey) {
    const opportunitiesBtn = document.getElementById(cfg.opportunityFirstBtnId);
    opportunitiesBtn.addEventListener('click', () => {
      state[cfg.opportunityFirstKey] = !state[cfg.opportunityFirstKey];
      opportunitiesBtn.classList.toggle('active', state[cfg.opportunityFirstKey]);
      renderTable();
    });
  }

  if (cfg.groupByLetter) {
    document.getElementById(cfg.expandAllLettersBtnId).addEventListener('click', () => {
      state[cfg.letterFoldsKey] = {};
      renderTable();
    });
    document.getElementById(cfg.collapseAllLettersBtnId).addEventListener('click', () => {
      const letters = new Set(items().map((it) => firstLetterKey(it.name)));
      const folds = {};
      letters.forEach((letter) => { folds[letter] = true; });
      state[cfg.letterFoldsKey] = folds;
      renderTable();
    });
  }

  document.getElementById(cfg.searchInputId).addEventListener('input', (e) => {
    state[cfg.searchKey] = e.target.value.trim().toLowerCase();
    renderTable();
  });

  document.getElementById(cfg.addItemFormId).addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById(cfg.itemNameInputId).value.trim();
    const purchasePrice = Number(document.getElementById(cfg.itemPriceInputId).value) || 0;
    const listedDate = todayISODate();
    if (!name) return;
    const itemId = uid();
    const newItem = { id: itemId, name };
    touchUpdatedAt(newItem);
    items().push(newItem);
    const sale = { id: uid(), jewelId: itemId, purchasePrice, listedDate, salePrice: null, saleDate: null };
    if (cfg.showQuantity) {
      sale.quantity = Number(document.getElementById(cfg.quantityInputId).value) || 1;
    }
    sales().push(sale);
    saveData();
    e.target.reset();
    document.getElementById(cfg.addItemFormId).classList.add('hidden');
    render();
  });

  function sortedItemsForPage() {
    const { column, direction } = state[cfg.sortKey];
    const q = state[cfg.searchKey];
    const list = q ? items().filter((it) => it.name.toLowerCase().includes(q)) : items();
    const rows = list.map((item) => ({ item, stats: computeItemStats(item) }));

    rows.sort((a, b) => {
      let va, vb;
      switch (column) {
        case 'name':
          va = a.item.name.toLowerCase();
          vb = b.item.name.toLowerCase();
          break;
        case 'avgPurchasePrice':
          va = a.stats.avgPurchasePrice;
          vb = b.stats.avgPurchasePrice;
          break;
        case 'count':
          va = a.stats.count;
          vb = b.stats.count;
          break;
        case 'totalGain':
          va = a.stats.totalGain;
          vb = b.stats.totalGain;
          break;
        case 'updatedAt':
          va = a.item.updatedAt;
          vb = b.item.updatedAt;
          break;
        case 'avgRatio':
        default:
          va = a.stats.avgRatio;
          vb = b.stats.avgRatio;
          break;
      }
      // Les deux null/undefined : garder un ordre stable au lieu de prétendre que va > vb
      // (sinon le tri sur une colonne où la plupart des lignes n'ont pas encore de valeur,
      // comme une "Dernière modification" jamais renseignée, paraît mélanger les lignes
      // au hasard au lieu de ne rien changer entre elles).
      if (va === null || va === undefined) return (vb === null || vb === undefined) ? 0 : 1;
      if (vb === null || vb === undefined) return -1;
      if (va < vb) return direction === 'asc' ? -1 : 1;
      if (va > vb) return direction === 'asc' ? 1 : -1;
      return 0;
    });

    return rows;
  }

  function itemRowHtml(item, stats) {
    const cat = classifyFlipRatio(stats.avgRatio);
    const ratioLabel = stats.avgRatio !== null ? formatPercent(stats.avgRatio * 100, 0) : '—';
    const gainCls = stats.totalGain === null ? '' : stats.totalGain >= 0 ? 'gain-positive' : 'gain-negative';
    const gainLabel = stats.totalGain === null ? '—' : (stats.totalGain >= 0 ? '+' : '') + formatKamas(stats.totalGain);
    const isOpportunity = isOpportunityStats(stats);
    const opportunityIcon = isOpportunity
      ? '<span class="opportunity-icon" title="Rentable et tout est vendu — plus rien en attente, bon candidat pour relancer un achat">🔁</span> '
      : '';
    const isOpen = state[cfg.openDetailKey] === item.id;
    const craftTooExpensiveTitle = item.craftTooExpensive && item.craftTooExpensiveSetAt
      ? ` title="Coché le ${formatDate(item.craftTooExpensiveSetAt)} — se décoche automatiquement ${formatExpiryCountdown(item.craftTooExpensiveSetAt)}"`
      : '';
    const craftTooExpensiveCell = cfg.showCraftTooExpensive
      ? `<td class="brisage-checkbox-cell"><input type="checkbox" class="craft-too-expensive-checkbox" data-id="${item.id}" ${item.craftTooExpensive ? 'checked' : ''}${craftTooExpensiveTitle}></td>`
      : '';
    const rowCls = [
      'clickable-row',
      isOpportunity ? 'jewel-row-opportunity' : '',
      cfg.showCraftTooExpensive && item.craftTooExpensive ? 'jewel-row-craft-expensive' : '',
      item.archived ? 'jewel-row-archived' : '',
    ].filter(Boolean).join(' ');
    const actionsHtml = item.archived
      ? `
        <button type="button" class="unarchive-item-btn" data-id="${item.id}">Désarchiver</button>
        <button type="button" class="delete-item-btn" data-id="${item.id}">Supprimer</button>
      `
      : `
        <button type="button" class="add-sale-btn primary-btn" data-id="${item.id}">+ Nouvel achat</button>
        <button type="button" class="archive-item-btn" data-id="${item.id}">Archiver</button>
        <button type="button" class="delete-item-btn" data-id="${item.id}">Supprimer</button>
      `;
    return `
      <tr data-item-id="${item.id}" class="${rowCls}">
        <td>
          <span class="expand-arrow">${isOpen ? '▼' : '▶'}</span>
          ${opportunityIcon}<span class="name-link" title="Cliquer pour renommer">${escapeHtml(item.name)}</span>
        </td>
        <td>${formatKamas(stats.avgPurchasePrice)}</td>
        <td>${stats.count}</td>
        <td class="${gainCls}">${gainLabel}</td>
        <td>
          <span class="badge ${cat.cls}">${cat.label}</span>
          <div class="ratio-note">${stats.avgRatio !== null ? ratioLabel + " du prix d'achat" : ''}</div>
        </td>
        ${craftTooExpensiveCell}
        <td>${formatDate(item.updatedAt)}</td>
        <td class="row-actions">${actionsHtml}</td>
      </tr>
      ${buildDetailRowHtml(item)}
    `;
  }

  function renderTable() {
    const tbody = document.getElementById(cfg.tableBodyId);
    const rows = sortedItemsForPage();

    if (rows.length === 0) {
      const q = state[cfg.searchKey];
      const message = q
        ? `Aucun ${cfg.itemNoun} ne correspond à "${escapeHtml(q)}".`
        : `Aucun ${cfg.itemNoun} pour le moment. Ajoute-en un avec "${cfg.addButtonLabel}".`;
      tbody.innerHTML = `<tr><td colspan="${cfg.mainColspan || 7}" class="empty-state">${message}</td></tr>`;
    } else {
      const archivedRows = rows.filter(({ item }) => item.archived);
      let activeRows = rows.filter(({ item }) => !item.archived);
      const archiveFolded = state[cfg.archiveFoldKey];

      // "À relancer en premier" : fait remonter en tête du tableau les objets rentables
      // et entièrement vendus (ceux qu'il n'y a plus qu'à racheter/recrafter), avant tout
      // le reste — y compris ce qui est encore en vente.
      let opportunityRows = [];
      if (cfg.opportunityFirstKey && state[cfg.opportunityFirstKey]) {
        opportunityRows = activeRows.filter(({ stats }) => isOpportunityStats(stats));
        activeRows = activeRows.filter(({ stats }) => !isOpportunityStats(stats));
        // Parmi les objets "à relancer", ceux qui ne sont pas marqués "craft trop cher"
        // passent en premier (on peut les relancer tout de suite), puis les autres —
        // peu importe le tri choisi par ailleurs, qui reste le tri secondaire à
        // l'intérieur de chacun des deux groupes (tri stable).
        // `craftTooExpensive` vaut `undefined` (pas `false`) tant que la case n'a jamais
        // été touchée sur un item : Number(undefined) donne NaN, qui cassait ce tri pour
        // tous les items jamais cochés (la grande majorité). Le `|| 0` ramène NaN à 0.
        opportunityRows.sort((a, b) => (Number(a.item.craftTooExpensive) || 0) - (Number(b.item.craftTooExpensive) || 0));
      }

      let html = '';
      if (opportunityRows.length > 0) {
        html += `
          <tr class="opportunity-section-header">
            <td colspan="${cfg.mainColspan || 7}">🔁 ${cfg.itemNounPluralCap} à relancer — rentables et entièrement vendus (${opportunityRows.length})</td>
          </tr>
        `;
        html += opportunityRows.map(({ item, stats }) => itemRowHtml(item, stats)).join('');
      }

      if (cfg.groupByLetter) {
        // Classement alphabétique sur la 1re lettre du nom, en sections repliables
        // individuellement ou toutes en même temps (boutons "Tout déplier"/"Tout replier").
        const letterFolds = state[cfg.letterFoldsKey] || {};
        html += groupRowsByLetter(activeRows).map(({ letter, rows: letterRows }) => {
          const letterFolded = !!letterFolds[letter];
          let group = `
            <tr class="fold-toggle-row" data-letter-toggle="${letter}">
              <td colspan="${cfg.mainColspan || 7}">
                <span class="expand-arrow">${letterFolded ? '▶' : '▼'}</span>
                <strong>${escapeHtml(letter)}</strong> (${letterRows.length})
              </td>
            </tr>
          `;
          if (!letterFolded) {
            group += letterRows.map(({ item, stats }) => itemRowHtml(item, stats)).join('');
          }
          return group;
        }).join('');
      } else {
        const profitableRows = activeRows.filter(({ stats }) => classifyFlipRatio(stats.avgRatio).cls !== 'pas-rentable');
        const nonProfitableRows = activeRows.filter(({ stats }) => classifyFlipRatio(stats.avgRatio).cls === 'pas-rentable');
        const folded = state[cfg.foldKey];

        html += profitableRows.map(({ item, stats }) => itemRowHtml(item, stats)).join('');

        if (nonProfitableRows.length > 0) {
          html += `
            <tr class="fold-toggle-row" data-fold-toggle="1">
              <td colspan="${cfg.mainColspan || 7}">
                <span class="expand-arrow">${folded ? '▶' : '▼'}</span>
                📁 ${cfg.itemNounPluralCap} non rentables (${nonProfitableRows.length})
              </td>
            </tr>
          `;
          if (!folded) {
            html += nonProfitableRows.map(({ item, stats }) => itemRowHtml(item, stats)).join('');
          }
        }
      }

      if (archivedRows.length > 0) {
        html += `
          <tr class="fold-toggle-row" data-archive-fold-toggle="1">
            <td colspan="${cfg.mainColspan || 7}">
              <span class="expand-arrow">${archiveFolded ? '▶' : '▼'}</span>
              🗄️ ${cfg.itemNounPluralCap} archivés (${archivedRows.length})
            </td>
          </tr>
        `;
        if (!archiveFolded) {
          html += archivedRows.map(({ item, stats }) => itemRowHtml(item, stats)).join('');
        }
      }

      tbody.innerHTML = html;
    }

    const foldToggleRow = tbody.querySelector('[data-fold-toggle]');
    if (foldToggleRow) {
      foldToggleRow.addEventListener('click', () => {
        state[cfg.foldKey] = !state[cfg.foldKey];
        renderTable();
      });
    }

    const archiveFoldToggleRow = tbody.querySelector('[data-archive-fold-toggle]');
    if (archiveFoldToggleRow) {
      archiveFoldToggleRow.addEventListener('click', () => {
        state[cfg.archiveFoldKey] = !state[cfg.archiveFoldKey];
        renderTable();
      });
    }

    tbody.querySelectorAll('[data-letter-toggle]').forEach((row) => {
      row.addEventListener('click', () => {
        const letter = row.dataset.letterToggle;
        if (!state[cfg.letterFoldsKey]) state[cfg.letterFoldsKey] = {};
        state[cfg.letterFoldsKey][letter] = !state[cfg.letterFoldsKey][letter];
        renderTable();
      });
    });

    tbody.querySelectorAll('tr[data-item-id]').forEach((row) => {
      row.addEventListener('click', (e) => {
        const id = row.dataset.itemId;
        if (e.target.closest('.row-actions')) return;
        // Replacing the row's DOM mid-click (via renderTable()) stops the checkbox's own
        // pending 'change' event from ever firing, so never re-render in reaction to a
        // click that landed on it — let its own change listener handle that.
        if (e.target.closest('.craft-too-expensive-checkbox')) return;
        if (e.target.closest('.name-link')) {
          openEditItemForm(id);
          return;
        }
        state[cfg.openDetailKey] = state[cfg.openDetailKey] === id ? null : id;
        renderTable();
      });
    });
    tbody.querySelectorAll('.add-sale-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => openAddSaleForm(e.target.dataset.id));
    });
    tbody.querySelectorAll('.edit-jewel-sale-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => openEditSaleForm(e.target.dataset.id));
    });
    tbody.querySelectorAll('.delete-jewel-sale-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const id = e.target.dataset.id;
        const sale = sales().find((s) => s.id === id);
        const item = sale && items().find((i) => i.id === sale.jewelId);
        if (item) touchUpdatedAt(item);
        markDeleted(id);
        state.data[cfg.salesKey] = sales().filter((s) => s.id !== id);
        saveData();
        render();
      });
    });
    tbody.querySelectorAll('.delete-item-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const id = e.target.dataset.id;
        const item = items().find((i) => i.id === id);
        const ok = await showConfirm(`Supprimer "${item.name}" et tous ses achats associés ?`, { danger: true });
        if (!ok) return;
        const relatedSaleIds = sales().filter((s) => s.jewelId === id).map((s) => s.id);
        markDeleted([id, ...relatedSaleIds]);
        state.data[cfg.itemsKey] = items().filter((i) => i.id !== id);
        state.data[cfg.salesKey] = sales().filter((s) => s.jewelId !== id);
        if (state[cfg.openDetailKey] === id) state[cfg.openDetailKey] = null;
        saveData();
        render();
      });
    });
    tbody.querySelectorAll('.craft-too-expensive-checkbox').forEach((checkbox) => {
      checkbox.addEventListener('change', (e) => {
        const item = items().find((i) => i.id === e.target.dataset.id);
        if (!item) return;
        item.craftTooExpensive = e.target.checked;
        // Horodatage pour expireCraftTooExpensiveFlags() : la case se décoche toute
        // seule 7 jours après avoir été cochée.
        item.craftTooExpensiveSetAt = e.target.checked ? new Date().toISOString() : null;
        touchUpdatedAt(item);
        saveData();
        renderTable();
      });
    });
    tbody.querySelectorAll('.archive-item-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const item = items().find((i) => i.id === e.target.dataset.id);
        if (!item) return;
        item.archived = true;
        touchUpdatedAt(item);
        saveData();
        renderTable();
      });
    });
    tbody.querySelectorAll('.unarchive-item-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const item = items().find((i) => i.id === e.target.dataset.id);
        if (!item) return;
        item.archived = false;
        touchUpdatedAt(item);
        saveData();
        renderTable();
      });
    });

    updateSortHeadersGeneric(cfg.tableId, state[cfg.sortKey]);
    renderTotals();
    syncLastWindowInputs();
  }

  document.querySelectorAll(`#${cfg.tableId} th[data-sort]`).forEach((th) => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      const sort = state[cfg.sortKey];
      if (sort.column === col) {
        sort.direction = sort.direction === 'asc' ? 'desc' : 'asc';
      } else {
        sort.column = col;
        sort.direction = col === 'name' ? 'asc' : 'desc';
      }
      renderTable();
    });
  });

  function buildSaleForm(itemName, prefillSale) {
    const template = document.getElementById(cfg.entryTemplateId);
    const form = template.content.firstElementChild.cloneNode(true);
    form.querySelector('.jewel-name-label').textContent = itemName;
    form.querySelector('.jewel-entry-form-title').textContent = prefillSale ? "Modifier l'achat" : 'Nouvel achat';

    if (prefillSale) {
      form.querySelector('.jewel-purchase-price').value = prefillSale.purchasePrice;
      const qtyInput = form.querySelector('.jewel-quantity');
      if (qtyInput) qtyInput.value = prefillSale.quantity ?? 1;
      if (prefillSale.salePrice !== null && prefillSale.salePrice !== undefined) {
        form.querySelector('.jewel-sale-price').value = prefillSale.salePrice;
      }
    }

    return form;
  }

  // Ni la date de mise en vente ni la date de vente ne se saisissent : la première
  // passe à aujourd'hui à la création puis reste figée, la seconde passe à aujourd'hui
  // dès qu'un prix de vente est renseigné pour la première fois et reste figée ensuite
  // (on ne les remet pas à jour si on corrige juste un prix sur une ligne existante).
  function readSaleForm(form, existingSale) {
    const purchasePrice = Number(form.querySelector('.jewel-purchase-price').value) || 0;
    const listedDate = (existingSale && existingSale.listedDate) || todayISODate();
    const salePriceRaw = form.querySelector('.jewel-sale-price').value;
    const salePrice = salePriceRaw === '' ? null : Number(salePriceRaw);
    const saleDate = salePrice === null ? null : (existingSale && existingSale.saleDate) || todayISODate();
    const result = { purchasePrice, listedDate, salePrice, saleDate };
    const qtyInput = form.querySelector('.jewel-quantity');
    if (qtyInput) result.quantity = Number(qtyInput.value) || 1;
    return result;
  }

  function openAddSaleForm(itemId) {
    closeInlineForms();
    const item = items().find((i) => i.id === itemId);
    if (!item) return;

    const form = buildSaleForm(item.name);
    form.querySelector('.cancel-btn').addEventListener('click', () => form.closest('tr').remove());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const sale = readSaleForm(form);
      sales().push({ id: uid(), jewelId: itemId, ...sale });
      touchUpdatedAt(item);
      saveData();
      render();
    });

    insertInlineForm(form, {
      afterRowSelector: `#${cfg.tableBodyId} tr[data-item-id="${itemId}"]`,
      holderClass: 'add-jewel-sale-holder',
      colspan: cfg.mainColspan || 7,
      focusSelector: '.jewel-purchase-price',
    });
  }

  function openEditSaleForm(saleId) {
    closeInlineForms();
    const sale = sales().find((s) => s.id === saleId);
    if (!sale) return;
    const item = items().find((i) => i.id === sale.jewelId);
    if (!item) return;

    const form = buildSaleForm(item.name, sale);
    form.querySelector('.cancel-btn').addEventListener('click', () => form.closest('tr').remove());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      Object.assign(sale, readSaleForm(form, sale));
      touchUpdatedAt(item);
      saveData();
      render();
    });

    insertInlineForm(form, {
      afterRowSelector: `.jewel-sales-table tr[data-sale-id="${saleId}"]`,
      holderClass: 'edit-jewel-sale-holder',
      colspan: 8,
      focusSelector: '.jewel-purchase-price',
    });
  }

  function openEditItemForm(itemId) {
    closeInlineForms();
    const item = items().find((i) => i.id === itemId);
    if (!item) return;

    const template = document.getElementById(cfg.editTemplateId);
    const form = template.content.firstElementChild.cloneNode(true);
    form.querySelector('.jewel-name-label').textContent = item.name;
    form.querySelector('.edit-jewel-name').value = item.name;

    form.querySelector('.cancel-btn').addEventListener('click', () => form.closest('tr').remove());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = form.querySelector('.edit-jewel-name').value.trim();
      if (!name) return;
      item.name = name;
      touchUpdatedAt(item);
      saveData();
      render();
    });

    insertInlineForm(form, {
      afterRowSelector: `#${cfg.tableBodyId} tr[data-item-id="${itemId}"]`,
      holderClass: 'edit-jewel-holder',
      colspan: cfg.mainColspan || 7,
      focusSelector: '.edit-jewel-name',
    });
  }

  function buildDetailRowHtml(item) {
    if (state[cfg.openDetailKey] !== item.id) return '';

    const itemSales = getSalesForItem(item.id).slice().sort((a, b) => new Date(b.listedDate) - new Date(a.listedDate));
    const detailColCount = cfg.showQuantity ? 10 : 8;

    const rowsHtml = itemSales.length === 0
      ? `<tr><td colspan="${detailColCount}" class="empty-state">Aucun achat enregistré</td></tr>`
      : itemSales.map((s) => {
        const sold = saleIsSold(s);
        const gain = saleGain(s);
        const delay = saleDelay(s);
        const gainCls = gain === null ? '' : gain >= 0 ? 'gain-positive' : 'gain-negative';
        const gainLabel = gain === null ? '—' : (gain >= 0 ? '+' : '') + formatKamas(gain);
        const statusBadge = sold
          ? '<span class="badge rentable">Vendu</span>'
          : '<span class="badge no-data">En vente</span>';
        const quantityCells = cfg.showQuantity
          ? `<td>${s.quantity ?? 1}</td><td>${formatKamas(s.purchasePrice / (s.quantity || 1))}</td>`
          : '';
        return `
          <tr data-sale-id="${s.id}">
            <td>${new Date(s.listedDate).toLocaleDateString('fr-FR')}</td>
            <td>${formatKamas(s.purchasePrice)}</td>
            ${quantityCells}
            <td>${statusBadge}</td>
            <td>${s.saleDate ? new Date(s.saleDate).toLocaleDateString('fr-FR') : '—'}</td>
            <td>${sold ? formatKamas(s.salePrice) : '—'}</td>
            <td>${delay === null ? '—' : delay + ' j'}</td>
            <td class="${gainCls}">${gainLabel}</td>
            <td class="row-actions">
              <button type="button" class="edit-jewel-sale-btn" data-id="${s.id}">Modifier</button>
              <button type="button" class="delete-jewel-sale-btn" data-id="${s.id}">✕</button>
            </td>
          </tr>
        `;
      }).join('');

    const quantityHeaders = cfg.showQuantity ? '<th>Quantité</th><th>Prix unitaire</th>' : '';

    return `
      <tr class="detail-row">
        <td colspan="${cfg.mainColspan || 7}">
          <div class="detail-panel">
            <h3>Historique — ${escapeHtml(item.name)}</h3>
            <table class="attempts-table jewel-sales-table">
              <thead>
                <tr><th>Mise en vente</th><th>Prix d'achat${cfg.showQuantity ? ' total' : ''}</th>${quantityHeaders}<th>Statut</th><th>Date de vente</th><th>Prix de vente</th><th>Délai</th><th>Gain</th><th class="actions-col"></th></tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </td>
      </tr>
    `;
  }

  function renderTotals() {
    const totalInvested = sales().reduce((s, e) => s + e.purchasePrice, 0);
    const totalCollected = sales().reduce((s, e) => s + (saleIsSold(e) ? e.salePrice : 0), 0);
    const net = totalCollected - totalInvested;

    document.getElementById(cfg.totalInvestedElId).textContent = formatKamas(totalInvested);
    document.getElementById(cfg.totalCollectedElId).textContent = formatKamas(totalCollected);

    const netEl = document.getElementById(cfg.totalNetElId);
    netEl.textContent = (net >= 0 ? '+' : '') + formatKamas(net);
    netEl.classList.remove('gain-positive', 'gain-negative');
    netEl.classList.add(net >= 0 ? 'gain-positive' : 'gain-negative');
  }

  document.getElementById(cfg.refreshBtnId).addEventListener('click', async () => {
    const btn = document.getElementById(cfg.refreshBtnId);
    btn.disabled = true;
    state.data = await loadData();
    render();
    btn.disabled = false;
  });

  return { renderTable };
}

const jewelryPage = createFlipPage({
  itemsKey: 'jewels',
  salesKey: 'jewelSales',
  sortKey: 'jewelrySort',
  searchKey: 'jewelrySearchQuery',
  openDetailKey: 'openJewelDetailId',
  foldKey: 'jewelryFoldNonProfitable',
  archiveFoldKey: 'jewelryFoldArchived',
  opportunityFirstKey: 'jewelryOpportunityFirst',
  opportunityFirstBtnId: 'jewelry-opportunities-btn',
  tableId: 'jewelry-table',
  tableBodyId: 'jewelry-table-body',
  addItemFormId: 'add-jewel-form',
  itemNameInputId: 'jewel-name',
  itemPriceInputId: 'jewel-purchase-price',
  showAddItemBtnId: 'show-add-jewel-btn',
  searchInputId: 'jewel-search',
  refreshBtnId: 'jewelry-refresh-btn',
  entryTemplateId: 'jewel-entry-template',
  editTemplateId: 'edit-jewel-template',
  totalInvestedElId: 'jewelry-total-invested',
  totalCollectedElId: 'jewelry-total-collected',
  totalNetElId: 'jewelry-total-net',
  itemNoun: 'bijou',
  itemNounPluralCap: 'Bijoux',
  addButtonLabel: '+ Nouveau bijou',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'jewelryLastWindow',
  levelMinInputId: 'jewelry-level-min',
  levelMaxInputId: 'jewelry-level-max',
});

const sculptoPage = createFlipPage({
  itemsKey: 'sculptoItems',
  salesKey: 'sculptoSales',
  sortKey: 'sculptoSort',
  searchKey: 'sculptoSearchQuery',
  openDetailKey: 'openSculptoDetailId',
  foldKey: 'sculptoFoldNonProfitable',
  archiveFoldKey: 'sculptoFoldArchived',
  opportunityFirstKey: 'sculptoOpportunityFirst',
  opportunityFirstBtnId: 'sculpto-opportunities-btn',
  tableId: 'sculpto-table',
  tableBodyId: 'sculpto-table-body',
  addItemFormId: 'add-sculpto-form',
  itemNameInputId: 'sculpto-name',
  itemPriceInputId: 'sculpto-purchase-price',
  showAddItemBtnId: 'show-add-sculpto-btn',
  searchInputId: 'sculpto-search',
  refreshBtnId: 'sculpto-refresh-btn',
  entryTemplateId: 'sculpto-entry-template',
  editTemplateId: 'edit-sculpto-template',
  totalInvestedElId: 'sculpto-total-invested',
  totalCollectedElId: 'sculpto-total-collected',
  totalNetElId: 'sculpto-total-net',
  itemNoun: 'objet',
  itemNounPluralCap: 'Objets',
  addButtonLabel: '+ Nouvel objet',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'sculptoLastWindow',
  levelMinInputId: 'sculpto-level-min',
  levelMaxInputId: 'sculpto-level-max',
});

const runeTransPage = createFlipPage({
  itemsKey: 'runeTransItems',
  salesKey: 'runeTransSales',
  sortKey: 'runeTransSort',
  searchKey: 'runeTransSearchQuery',
  openDetailKey: 'openRuneTransDetailId',
  foldKey: 'runeTransFoldNonProfitable',
  archiveFoldKey: 'runeTransFoldArchived',
  opportunityFirstKey: 'runeTransOpportunityFirst',
  opportunityFirstBtnId: 'runetrans-opportunities-btn',
  tableId: 'runetrans-table',
  tableBodyId: 'runetrans-table-body',
  addItemFormId: 'add-runetrans-form',
  itemNameInputId: 'runetrans-name',
  itemPriceInputId: 'runetrans-craft-cost',
  showAddItemBtnId: 'show-add-runetrans-btn',
  searchInputId: 'runetrans-search',
  refreshBtnId: 'runetrans-refresh-btn',
  entryTemplateId: 'runetrans-entry-template',
  editTemplateId: 'edit-runetrans-template',
  totalInvestedElId: 'runetrans-total-invested',
  totalCollectedElId: 'runetrans-total-collected',
  totalNetElId: 'runetrans-total-net',
  itemNoun: 'objet',
  itemNounPluralCap: 'Objets',
  addButtonLabel: '+ Nouvel objet',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'runeTransLastWindow',
  levelMinInputId: 'runetrans-level-min',
  levelMaxInputId: 'runetrans-level-max',
});

const tailleurPage = createFlipPage({
  itemsKey: 'tailleurItems',
  salesKey: 'tailleurSales',
  sortKey: 'tailleurSort',
  searchKey: 'tailleurSearchQuery',
  openDetailKey: 'openTailleurDetailId',
  foldKey: 'tailleurFoldNonProfitable',
  archiveFoldKey: 'tailleurFoldArchived',
  opportunityFirstKey: 'tailleurOpportunityFirst',
  opportunityFirstBtnId: 'tailleur-opportunities-btn',
  tableId: 'tailleur-table',
  tableBodyId: 'tailleur-table-body',
  addItemFormId: 'add-tailleur-form',
  itemNameInputId: 'tailleur-name',
  itemPriceInputId: 'tailleur-purchase-price',
  showAddItemBtnId: 'show-add-tailleur-btn',
  searchInputId: 'tailleur-search',
  refreshBtnId: 'tailleur-refresh-btn',
  entryTemplateId: 'tailleur-entry-template',
  editTemplateId: 'edit-tailleur-template',
  totalInvestedElId: 'tailleur-total-invested',
  totalCollectedElId: 'tailleur-total-collected',
  totalNetElId: 'tailleur-total-net',
  itemNoun: 'objet',
  itemNounPluralCap: 'Objets',
  addButtonLabel: '+ Nouvel objet',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'tailleurLastWindow',
  levelMinInputId: 'tailleur-level-min',
  levelMaxInputId: 'tailleur-level-max',
});

const alchimistePage = createFlipPage({
  itemsKey: 'alchimisteItems',
  salesKey: 'alchimisteSales',
  sortKey: 'alchimisteSort',
  searchKey: 'alchimisteSearchQuery',
  openDetailKey: 'openAlchimisteDetailId',
  foldKey: 'alchimisteFoldNonProfitable',
  archiveFoldKey: 'alchimisteFoldArchived',
  opportunityFirstKey: 'alchimisteOpportunityFirst',
  opportunityFirstBtnId: 'alchimiste-opportunities-btn',
  tableId: 'alchimiste-table',
  tableBodyId: 'alchimiste-table-body',
  addItemFormId: 'add-alchimiste-form',
  itemNameInputId: 'alchimiste-name',
  itemPriceInputId: 'alchimiste-purchase-price',
  showQuantity: true,
  quantityInputId: 'alchimiste-quantity',
  showAddItemBtnId: 'show-add-alchimiste-btn',
  searchInputId: 'alchimiste-search',
  refreshBtnId: 'alchimiste-refresh-btn',
  entryTemplateId: 'alchimiste-entry-template',
  editTemplateId: 'edit-alchimiste-template',
  totalInvestedElId: 'alchimiste-total-invested',
  totalCollectedElId: 'alchimiste-total-collected',
  totalNetElId: 'alchimiste-total-net',
  itemNoun: 'objet',
  itemNounPluralCap: 'Objets',
  addButtonLabel: '+ Nouvel objet',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'alchimisteLastWindow',
  levelMinInputId: 'alchimiste-level-min',
  levelMaxInputId: 'alchimiste-level-max',
});

const faconneurPage = createFlipPage({
  itemsKey: 'faconneurItems',
  salesKey: 'faconneurSales',
  sortKey: 'faconneurSort',
  searchKey: 'faconneurSearchQuery',
  openDetailKey: 'openFaconneurDetailId',
  foldKey: 'faconneurFoldNonProfitable',
  archiveFoldKey: 'faconneurFoldArchived',
  opportunityFirstKey: 'faconneurOpportunityFirst',
  opportunityFirstBtnId: 'faconneur-opportunities-btn',
  groupByLetter: true,
  letterFoldsKey: 'faconneurLetterFolds',
  expandAllLettersBtnId: 'faconneur-expand-all-letters-btn',
  collapseAllLettersBtnId: 'faconneur-collapse-all-letters-btn',
  tableId: 'faconneur-table',
  tableBodyId: 'faconneur-table-body',
  addItemFormId: 'add-faconneur-form',
  itemNameInputId: 'faconneur-name',
  itemPriceInputId: 'faconneur-purchase-price',
  showAddItemBtnId: 'show-add-faconneur-btn',
  searchInputId: 'faconneur-search',
  refreshBtnId: 'faconneur-refresh-btn',
  entryTemplateId: 'faconneur-entry-template',
  editTemplateId: 'edit-faconneur-template',
  totalInvestedElId: 'faconneur-total-invested',
  totalCollectedElId: 'faconneur-total-collected',
  totalNetElId: 'faconneur-total-net',
  itemNoun: 'objet',
  itemNounPluralCap: 'Objets',
  addButtonLabel: '+ Nouvel objet',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'faconneurLastWindow',
  levelMinInputId: 'faconneur-level-min',
  levelMaxInputId: 'faconneur-level-max',
});

const faconneurTitiPage = createFlipPage({
  itemsKey: 'faconneurTitiItems',
  salesKey: 'faconneurTitiSales',
  sortKey: 'faconneurTitiSort',
  searchKey: 'faconneurTitiSearchQuery',
  openDetailKey: 'openFaconneurTitiDetailId',
  foldKey: 'faconneurTitiFoldNonProfitable',
  archiveFoldKey: 'faconneurTitiFoldArchived',
  opportunityFirstKey: 'faconneurTitiOpportunityFirst',
  opportunityFirstBtnId: 'faconneurtiti-opportunities-btn',
  groupByLetter: true,
  letterFoldsKey: 'faconneurTitiLetterFolds',
  expandAllLettersBtnId: 'faconneurtiti-expand-all-letters-btn',
  collapseAllLettersBtnId: 'faconneurtiti-collapse-all-letters-btn',
  tableId: 'faconneurtiti-table',
  tableBodyId: 'faconneurtiti-table-body',
  addItemFormId: 'add-faconneurtiti-form',
  itemNameInputId: 'faconneurtiti-name',
  itemPriceInputId: 'faconneurtiti-purchase-price',
  showAddItemBtnId: 'show-add-faconneurtiti-btn',
  searchInputId: 'faconneurtiti-search',
  refreshBtnId: 'faconneurtiti-refresh-btn',
  entryTemplateId: 'faconneurtiti-entry-template',
  editTemplateId: 'edit-faconneurtiti-template',
  totalInvestedElId: 'faconneurtiti-total-invested',
  totalCollectedElId: 'faconneurtiti-total-collected',
  totalNetElId: 'faconneurtiti-total-net',
  itemNoun: 'objet',
  itemNounPluralCap: 'Objets',
  addButtonLabel: '+ Nouvel objet',
  showCraftTooExpensive: true,
  mainColspan: 8,
  lastWindowKey: 'faconneurTitiLastWindow',
  levelMinInputId: 'faconneurtiti-level-min',
  levelMaxInputId: 'faconneurtiti-level-max',
});

// ---------- Brisage (simple, manually-entered items — no essai tracking) ----------

document.getElementById('show-add-brisage-btn').addEventListener('click', () => {
  document.getElementById('add-brisage-form').classList.toggle('hidden');
});

document.getElementById('brisage-search').addEventListener('input', (e) => {
  state.brisageSearchQuery = e.target.value.trim().toLowerCase();
  renderBrisageTable();
});

document.getElementById('add-brisage-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('brisage-name').value.trim();
  if (!name) return;
  const stillProfitable = document.getElementById('brisage-still-profitable').checked;
  const newBrisageItem = {
    id: uid(),
    name,
    purchasePrice: Number(document.getElementById('brisage-purchase-price').value) || 0,
    craftPrice: Number(document.getElementById('brisage-craft-price').value) || 0,
    profitabilityPercent: Number(document.getElementById('brisage-profitability-percent').value) || 0,
    breakPercent: Number(document.getElementById('brisage-break-percent').value) || 0,
    stillProfitable,
    uncheckedSince: stillProfitable ? null : todayISODate(),
  };
  touchUpdatedAt(newBrisageItem);
  state.data.brisageItems.push(newBrisageItem);
  saveData();
  e.target.reset();
  document.getElementById('brisage-still-profitable').checked = true;
  document.getElementById('add-brisage-form').classList.add('hidden');
  render();
});

document.querySelectorAll('#brisage-table th[data-sort]').forEach((th) => {
  th.addEventListener('click', () => {
    const col = th.dataset.sort;
    const sort = state.brisageSort;
    if (sort.column === col) {
      sort.direction = sort.direction === 'asc' ? 'desc' : 'asc';
    } else {
      sort.column = col;
      sort.direction = col === 'name' ? 'asc' : 'desc';
    }
    renderBrisageTable();
  });
});

document.getElementById('brisage-refresh-btn').addEventListener('click', async () => {
  const btn = document.getElementById('brisage-refresh-btn');
  btn.disabled = true;
  state.data = await loadData();
  render();
  btn.disabled = false;
});

const BRISAGE_RECHECK_DAYS = 7;

// Unchecking "encore rentable" is meant as a temporary flag (e.g. a price spike) — it
// re-checks itself automatically after a week to prompt giving it another look. Runs on
// every render (there's no server-side cron on a static site), so it takes effect the
// next time anyone has the page open after the 7 days elapse, not the instant they pass.
function recheckBrisageProfitableFlags() {
  let changed = false;
  state.data.brisageItems.forEach((item) => {
    if (!item.stillProfitable && item.uncheckedSince) {
      const ageDays = (Date.now() - new Date(item.uncheckedSince).getTime()) / 86400000;
      if (ageDays >= BRISAGE_RECHECK_DAYS) {
        item.stillProfitable = true;
        item.uncheckedSince = null;
        touchUpdatedAt(item);
        changed = true;
      }
    }
  });
  if (changed) saveData();
}

function brisageProfitableAgeNote(item) {
  if (item.stillProfitable || !item.uncheckedSince) return '';
  const ageDays = Math.floor((Date.now() - new Date(item.uncheckedSince).getTime()) / 86400000);
  const remaining = Math.max(0, BRISAGE_RECHECK_DAYS - ageDays);
  return `<div class="ratio-note">Décoché ${ageDays === 0 ? "aujourd'hui" : `il y a ${ageDays} j`} (recoché dans ${remaining} j)</div>`;
}

function sortedBrisageItems() {
  const { column, direction } = state.brisageSort;
  const q = state.brisageSearchQuery;
  const list = q ? state.data.brisageItems.filter((it) => it.name.toLowerCase().includes(q)) : state.data.brisageItems;
  const rows = list.slice();

  rows.sort((a, b) => {
    let va = a[column];
    let vb = b[column];
    if (column === 'name') {
      va = a.name.toLowerCase();
      vb = b.name.toLowerCase();
    } else if (column === 'stillProfitable') {
      va = a.stillProfitable ? 1 : 0;
      vb = b.stillProfitable ? 1 : 0;
    }
    if (va === null || va === undefined) return (vb === null || vb === undefined) ? 0 : 1;
    if (vb === null || vb === undefined) return -1;
    if (va < vb) return direction === 'asc' ? -1 : 1;
    if (va > vb) return direction === 'asc' ? 1 : -1;
    return 0;
  });

  return rows;
}

function brisageRowHtml(item) {
  return `
    <tr data-id="${item.id}" class="${item.stillProfitable ? '' : 'brisage-row-not-profitable'}">
      <td><input type="text" class="brisage-field brisage-name-input" data-id="${item.id}" data-field="name" value="${escapeHtml(item.name)}"></td>
      <td><input type="number" class="brisage-field" min="0" step="1" data-id="${item.id}" data-field="purchasePrice" value="${item.purchasePrice}"></td>
      <td><input type="number" class="brisage-field" min="0" step="1" data-id="${item.id}" data-field="craftPrice" value="${item.craftPrice}"></td>
      <td><input type="number" class="brisage-field" min="0" step="0.01" data-id="${item.id}" data-field="profitabilityPercent" value="${item.profitabilityPercent}"> %</td>
      <td><input type="number" class="brisage-field" min="0" step="0.01" data-id="${item.id}" data-field="breakPercent" value="${item.breakPercent}"> %</td>
      <td class="brisage-checkbox-cell">
        <input type="checkbox" class="brisage-profitable-checkbox" data-id="${item.id}" ${item.stillProfitable ? 'checked' : ''}>
        ${brisageProfitableAgeNote(item)}
      </td>
      <td>${formatDate(item.updatedAt)}</td>
      <td class="row-actions">
        <button type="button" class="delete-brisage-btn" data-id="${item.id}">Supprimer</button>
      </td>
    </tr>
  `;
}

function renderBrisageTable() {
  recheckBrisageProfitableFlags();
  const tbody = document.getElementById('brisage-table-body');
  const rows = sortedBrisageItems();

  if (rows.length === 0) {
    const q = state.brisageSearchQuery;
    const message = q
      ? `Aucun objet ne correspond à "${escapeHtml(q)}".`
      : 'Aucun objet pour le moment. Ajoute-en un avec "+ Nouvel objet".';
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">${message}</td></tr>`;
  } else {
    tbody.innerHTML = rows.map(brisageRowHtml).join('');
  }

  tbody.querySelectorAll('.brisage-field').forEach((input) => {
    input.addEventListener('change', (e) => {
      const item = state.data.brisageItems.find((it) => it.id === e.target.dataset.id);
      if (!item) return;
      const field = e.target.dataset.field;
      if (field === 'name') {
        const name = e.target.value.trim();
        if (!name) { e.target.value = item.name; return; }
        item.name = name;
      } else {
        item[field] = Number(e.target.value) || 0;
      }
      touchUpdatedAt(item);
      saveData();
    });
  });

  tbody.querySelectorAll('.brisage-profitable-checkbox').forEach((checkbox) => {
    checkbox.addEventListener('change', (e) => {
      const item = state.data.brisageItems.find((it) => it.id === e.target.dataset.id);
      if (!item) return;
      item.stillProfitable = e.target.checked;
      item.uncheckedSince = e.target.checked ? null : todayISODate();
      touchUpdatedAt(item);
      saveData();
      renderBrisageTable();
    });
  });

  tbody.querySelectorAll('.delete-brisage-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const id = e.target.dataset.id;
      const item = state.data.brisageItems.find((it) => it.id === id);
      const ok = await showConfirm(`Supprimer "${item.name}" ?`, { danger: true });
      if (!ok) return;
      markDeleted(id);
      state.data.brisageItems = state.data.brisageItems.filter((it) => it.id !== id);
      saveData();
      renderBrisageTable();
    });
  });

  updateSortHeadersGeneric('brisage-table', state.brisageSort);
}

// ---------- Utils ----------

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function render() {
  closeInlineForms();
  jewelryPage.renderTable();
  sculptoPage.renderTable();
  runeTransPage.renderTable();
  tailleurPage.renderTable();
  alchimistePage.renderTable();
  faconneurPage.renderTable();
  faconneurTitiPage.renderTable();
  renderBrisageTable();
}

// ---------- Legacy localStorage import (pre-Supabase data left on a browser) ----------

const LEGACY_STORAGE_KEY = 'dofusBrisageData';

// Fusionne deux tableaux (par id) en préférant, quand les DEUX côtés ont le même id, la
// version la plus récente (updatedAt) plutôt que systématiquement la locale : un onglet A
// qui vient de modifier un objet, suivi d'un onglet B tournant une copie plus ancienne de
// CE MÊME objet qui sauvegarde pour une tout autre raison, ne doit pas silencieusement
// écraser la modif de A avec sa copie périmée — constaté le 2026-11-12 ("Dernière
// modification" revenue en arrière après l'ajout d'un nouvel achat). Pour les tableaux
// sans updatedAt (ex: les achats/ventes), le comportement historique (local gagne) reste
// inchangé, faute d'un moyen fiable de dire lequel est le plus récent.
function mergeById(baseArr, incomingArr) {
  const incomingById = new Map(incomingArr.map((x) => [x.id, x]));
  const merged = baseArr.map((localItem) => {
    const remoteItem = incomingById.get(localItem.id);
    if (remoteItem === undefined) return localItem;
    incomingById.delete(localItem.id);
    if (localItem.updatedAt && remoteItem.updatedAt) {
      return remoteItem.updatedAt > localItem.updatedAt ? remoteItem : localItem;
    }
    return localItem;
  });
  return [...merged, ...incomingById.values()];
}

function readLegacyData() {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const legacy = {
      runeTypes: parsed.runeTypes || [],
      items: parsed.items || [],
      attempts: parsed.attempts || [],
    };
    const hasData = legacy.runeTypes.length || legacy.items.length || legacy.attempts.length;
    return hasData ? legacy : null;
  } catch (e) {
    console.error('Anciennes données locales illisibles', e);
    return null;
  }
}

function checkLegacyData() {
  if (readLegacyData()) {
    document.getElementById('legacy-import-banner').classList.remove('hidden');
  }
}

// ---------- Copie locale (filet de sécurité, voir saveLocalMirror()) ----------

// Comparaison stable (clés triées) pour ne pas signaler une différence qui n'en est pas
// une à cause du simple ordre des clés entre deux objets par ailleurs identiques.
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function checkLocalMirror() {
  const mirror = readLocalMirror();
  if (!mirror || !mirror.data) return;
  // La copie contient aussi les données de la page "Up de familiers" (même ligne Supabase),
  // que loadData() ne relit pas : ne comparer que ce que cet outil charge, sinon le bandeau
  // revient à chaque rechargement.
  const mirrorConnu = Object.fromEntries(Object.keys(state.data).filter((k) => k in mirror.data).map((k) => [k, mirror.data[k]]));
  if (stableStringify(mirrorConnu) === stableStringify(state.data)) return;

  const dateEl = document.getElementById('local-mirror-date');
  if (dateEl) {
    dateEl.textContent = mirror.savedAt ? new Date(mirror.savedAt).toLocaleString('fr-FR') : 'date inconnue';
  }
  document.getElementById('local-mirror-banner').classList.remove('hidden');
}

document.getElementById('import-legacy-btn').addEventListener('click', async () => {
  const legacy = readLegacyData();
  if (!legacy) return;
  const btn = document.getElementById('import-legacy-btn');
  btn.disabled = true;
  state.data = {
    ...state.data,
    runeTypes: mergeById(state.data.runeTypes, legacy.runeTypes),
    items: mergeById(state.data.items, legacy.items),
    attempts: mergeById(state.data.attempts, legacy.attempts),
  };
  await saveData();
  localStorage.removeItem(LEGACY_STORAGE_KEY);
  document.getElementById('legacy-import-banner').classList.add('hidden');
  render();
  btn.disabled = false;
});

document.getElementById('dismiss-legacy-btn').addEventListener('click', () => {
  document.getElementById('legacy-import-banner').classList.add('hidden');
});

document.getElementById('merge-local-mirror-btn').addEventListener('click', async () => {
  const mirror = readLocalMirror();
  if (!mirror || !mirror.data) return;
  const btn = document.getElementById('merge-local-mirror-btn');
  btn.disabled = true;
  // Même logique de fusion sans perte que pour le serveur (ajouts conservés des deux
  // côtés, la copie locale l'emporte en cas de conflit sur un même id).
  state.data = mergeStateForSave(mirror.data, state.data);
  await saveData();
  document.getElementById('local-mirror-banner').classList.add('hidden');
  render();
  btn.disabled = false;
});

document.getElementById('dismiss-local-mirror-btn').addEventListener('click', () => {
  document.getElementById('local-mirror-banner').classList.add('hidden');
});

document.getElementById('reload-for-update-btn').addEventListener('click', () => {
  window.location.reload();
});

// Sauvegarde locale manuelle : indépendante de tout bug éventuel côté sauvegarde/serveur,
// entièrement sous le contrôle de l'utilisateur — un filet de sécurité qui ne dépend pas
// de faire confiance au code de synchronisation.
document.getElementById('export-backup-btn').addEventListener('click', () => {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dofus-brisage-sauvegarde-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

const VERSION_CHECK_INTERVAL_MS = 5 * 60 * 1000;

async function init() {
  state.data = await loadData();
  if (expireCraftTooExpensiveFlags()) saveData();
  render();
  document.body.classList.remove('loading');
  try {
    const savedTab = sessionStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (savedTab) {
      switchToTab(savedTab);
      sessionStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
    }
  } catch (e) { /* stockage indisponible, tant pis — on garde l'onglet par défaut */ }
  checkLegacyData();
  checkLocalMirror();
  checkForNewVersion();
  setInterval(checkForNewVersion, VERSION_CHECK_INTERVAL_MS);
  // Un onglet resté ouvert plusieurs jours doit aussi voir les cases "Craft trop cher ?"
  // se décocher toutes seules sans attendre un rechargement de page.
  setInterval(() => {
    if (expireCraftTooExpensiveFlags()) {
      saveData();
      render();
    }
  }, VERSION_CHECK_INTERVAL_MS);
}

init();
