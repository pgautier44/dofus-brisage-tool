// Couche de stockage du module "Up de familiers" — partage la MÊME ligne Supabase
// (table `app_state`, id='default') que app.js, pour profiter du même filet anti-
// écrasement entre appareils. app.js et cette page sont deux documents HTML séparés (donc
// deux contextes JS séparés) : plutôt que de risquer un refactor de app.js (l'utilisateur a
// demandé explicitement de ne pas y toucher), la logique de fusion sûre (mergeById /
// mergeStateForSave) est dupliquée ici à l'identique. Si ce filet est corrigé dans app.js un
// jour, reporter le correctif ici aussi.

const FAMILIERS_KEYS = [
  'familiersResOverrides',
  'familiersAnnonceOverrides',
  'familiersFamilierMeta',
  'familiersAchats',
  'familiersVentes',
];

function emptyFamiliersData() {
  const d = {};
  FAMILIERS_KEYS.forEach((k) => { d[k] = []; });
  return d;
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

async function fetchRemoteRow(supabaseClient) {
  return supabaseClient.from('app_state').select('data').eq('id', 'default').single();
}

/** Ne lit QUE les clés de ce module, avec des valeurs par défaut — les autres clés du blob
 *  (celles de app.js) ne sont jamais chargées ici, mais mergeStateForSave() les préservera
 *  quand même à l'écriture (voir doSave ci-dessous). */
export async function loadFamiliersData(supabaseClient) {
  let { data, error } = await fetchRemoteRow(supabaseClient);
  if (error) {
    await new Promise((r) => setTimeout(r, 800));
    ({ data, error } = await fetchRemoteRow(supabaseClient));
  }
  if (error) {
    console.error('Impossible de charger les données', error);
    return { data: emptyFamiliersData(), loadError: true };
  }
  const d = data.data || {};
  const out = {};
  FAMILIERS_KEYS.forEach((k) => { out[k] = d[k] || []; });
  return { data: out, loadError: false };
}

// Copié de app.js (mergeById) : fusionne deux tableaux par `.id`, en gardant la version la
// plus récente (`updatedAt`) quand les deux existent.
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

// Copié de app.js (mergeStateForSave) : générique sur TOUTES les clés du blob (y compris
// celles de app.js, jamais chargées ici) — un tableau se fusionne par id, une valeur simple
// garde la version locale si définie, sinon la version serveur. deletedIds est partagé avec
// app.js pour que les suppressions de CE module (ex: annuler une saisie "indisponible") ne
// soient jamais ramenées par un onglet périmé.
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

/** Enregistre uniquement les clés de ce module ; les autres clés du blob (app.js) sont
 *  préservées via la fusion générique avec ce qui est actuellement sur le serveur. */
export async function saveFamiliersData(supabaseClient, localFamiliersData) {
  const { data: remoteRow, error: fetchError } = await fetchRemoteRow(supabaseClient);
  if (fetchError || !remoteRow) {
    // Ce module ne connaît que ses clés : écrire sans la version du serveur effacerait
    // toutes les données de l'outil principal.
    console.error('Impossible de relire les données avant de sauvegarder', fetchError);
    return { ok: false };
  }
  const merged = mergeStateForSave(localFamiliersData, remoteRow.data);
  const { error } = await supabaseClient
    .from('app_state')
    .update({ data: merged, updated_at: new Date().toISOString() })
    .eq('id', 'default');
  if (error) {
    console.error('Impossible de sauvegarder les données', error);
    return { ok: false };
  }
  return { ok: true };
}

export function markDeletedLocal(localFamiliersData, ids) {
  if (!localFamiliersData.deletedIds) localFamiliersData.deletedIds = [];
  (Array.isArray(ids) ? ids : [ids]).forEach((id) => {
    if (id && !localFamiliersData.deletedIds.includes(id)) localFamiliersData.deletedIds.push(id);
  });
}
