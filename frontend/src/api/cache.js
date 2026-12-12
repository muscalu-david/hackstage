// Local browser cache (IndexedDB) for DropLoop:
//  - active workspace state (Archive files + Analysis selection + Variants + Insights)
//  - multi-project history so complete projects (not just samples) stay saved and switchable

const DB_NAME = 'droploop-cache-v2';
const KV_STORE = 'kv';
const PROJECTS_STORE = 'projects';
const ACTIVE_KEY = 'active_state';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV_STORE)) {
        db.createObjectStore(KV_STORE);
      }
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'archiveKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function runTx(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    const req = fn(store);
    if (req) {
      req.onsuccess = () => {
        result = req.result;
      };
      req.onerror = () => reject(req.error);
    }
    tx.oncomplete = () => {
      db.close();
      resolve(result ?? null);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/**
 * Strip temporary blob: URLs before persisting metadata; real /files/... URLs stay intact.
 */
function stripBlobUrls(project) {
  if (!project) return null;
  const cleanUrl = (u) => (u && u.startsWith('blob:') ? null : u || null);
  return {
    ...project,
    master: project.master ? { ...project.master, url: cleanUrl(project.master.url) } : null,
    clips: (project.clips || []).map((c) => ({
      ...c,
      url: cleanUrl(c.url),
      thumbnail_url: cleanUrl(c.thumbnail_url),
    })),
    variants: (project.variants || []).map((v) => ({
      ...v,
      video_url: cleanUrl(v.video_url),
      thumbnail_url: cleanUrl(v.thumbnail_url),
      shots: (v.shots || []).map((s) => ({ ...s, url: cleanUrl(s.url) })),
    })),
  };
}

function stripVariantBlobUrls(variants) {
  return (variants || []).map((v) => ({
    ...v,
    video_url: v.video_url?.startsWith('blob:') ? null : v.video_url || null,
    thumbnail_url: v.thumbnail_url?.startsWith('blob:') ? null : v.thumbnail_url || null,
    shots: (v.shots || []).map((s) => ({
      ...s,
      url: s.url?.startsWith('blob:') ? null : s.url || null,
    })),
  }));
}

/**
 * Re-attach fresh blob: URLs from cached File objects to a restored project + variants.
 */
export function rehydrateMediaUrls(project, variants, masterFile, clipFiles) {
  const masterUrl = masterFile ? URL.createObjectURL(masterFile) : null;
  const clipUrlByName = new Map();
  for (const f of clipFiles || []) {
    if (f?.name) clipUrlByName.set(f.name, URL.createObjectURL(f));
  }

  const nextProject = project
    ? {
        ...project,
        master: project.master
          ? { ...project.master, url: project.master.url || masterUrl }
          : masterFile
            ? { name: masterFile.name, url: masterUrl }
            : null,
        clips: (project.clips || []).map((c) => ({
          ...c,
          url: c.url || clipUrlByName.get(c.name) || null,
        })),
      }
    : null;

  const nextVariants = (variants || []).map((v) => ({
    ...v,
    shots: (v.shots || []).map((s) => ({
      ...s,
      url: s.url || clipUrlByName.get(s.clip_name) || null,
    })),
  }));

  return {
    project: nextProject,
    variants: nextVariants,
    clipUrlByName,
    masterUrl,
  };
}

function buildRecord(input) {
  const cleanProject = stripBlobUrls(input.project);
  const cleanVariants = stripVariantBlobUrls(input.variants);
  const clipCount = Math.max(cleanProject?.clips?.length || 0, (input.clipFiles || []).length);
  const masterName = cleanProject?.master?.name || input.masterFile?.name || '';
  const title =
    (input.title || '').trim() ||
    cleanProject?.title ||
    masterName.replace(/\.[^.]+$/, '') ||
    'Proiect fără titlu';

  return {
    archiveKey: input.archiveKey,
    title,
    isSample: Boolean(input.isSample),
    savedAt: Date.now(),
    liveProjectId: input.liveProjectId || null,
    apiMode: input.apiMode || 'mock',
    masterName,
    clipCount,
    variantCount: cleanVariants.length,
    bpm: cleanProject?.analysis?.bpm || null,
    duration: cleanProject?.analysis?.duration || null,
    hasAnalysis: Boolean(cleanProject?.analysis),
    hookId: input.hookId || 'h1',
    manualHook: input.manualHook || null,
    selectedVariantId: input.selectedVariantId || null,
    generatePrefs: input.generatePrefs || null,
    insightsDone: Boolean(input.insightsDone),
    activeStep: input.activeStep ?? 1,
    masterFile: input.masterFile || null,
    clipFiles: Array.isArray(input.clipFiles) ? input.clipFiles : [],
    project: cleanProject,
    variants: cleanVariants,
  };
}

export function summarizeRecord(r) {
  return {
    archiveKey: r.archiveKey,
    title: r.title,
    isSample: Boolean(r.isSample),
    savedAt: r.savedAt,
    liveProjectId: r.liveProjectId || null,
    apiMode: r.apiMode || 'mock',
    source: r.source || (r.liveProjectId ? 'server' : 'local'),
    masterName: r.masterName || '',
    hasMasterFile: Boolean(r.masterFile || r.masterName),
    storedMediaCount: (r.clipFiles?.length || 0) + (r.masterFile ? 1 : 0),
    clipCount: r.clipCount || 0,
    variantCount: r.variantCount || 0,
    bpm: r.bpm || null,
    duration: r.duration || null,
    hasAnalysis: Boolean(r.hasAnalysis),
    insightsDone: Boolean(r.insightsDone),
  };
}

/**
 * Merge local IndexedDB saved projects with backend disk projects (GET /api/projects).
 */
export function mergeProjectSummaries(localList, serverList) {
  const byKey = new Map();

  for (const item of localList || []) {
    byKey.set(item.archiveKey, summarizeRecord(item));
  }

  for (const srv of serverList || []) {
    const key = `live_${srv.id}`;
    const existing = byKey.get(key);
    byKey.set(key, {
      archiveKey: key,
      title: srv.title || existing?.title || srv.masterName || srv.id,
      isSample: existing?.isSample ?? false,
      savedAt: Math.max(srv.savedAt || 0, existing?.savedAt || 0),
      liveProjectId: srv.id,
      apiMode: 'live',
      source: 'server',
      masterName: srv.masterName || existing?.masterName || '',
      clipCount: srv.clipCount ?? existing?.clipCount ?? 0,
      variantCount: Math.max(srv.variantCount ?? 0, existing?.variantCount ?? 0),
      bpm: srv.bpm ?? existing?.bpm ?? null,
      duration: srv.duration ?? existing?.duration ?? null,
      hasAnalysis: Boolean(srv.hasAnalysis || existing?.hasAnalysis),
      insightsDone: Boolean(existing?.insightsDone),
    });
  }

  return Array.from(byKey.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

/**
 * Save active workspace state (Archive + Analysis + Variants + Insights).
 */
export async function saveArchiveCache(input) {
  try {
    await runTx(KV_STORE, 'readwrite', (store) => store.put(buildRecord(input), ACTIVE_KEY));
  } catch {
    // Ignore storage quota or private-mode restrictions gracefully
  }
}

export async function loadArchiveCache() {
  try {
    return await runTx(KV_STORE, 'readonly', (store) => store.get(ACTIVE_KEY));
  } catch {
    return null;
  }
}

export async function clearArchiveCache() {
  try {
    await runTx(KV_STORE, 'readwrite', (store) => store.delete(ACTIVE_KEY));
  } catch {
    // ignore
  }
}

/**
 * Save (or update) a complete project snapshot in the multi-project archive history.
 */
export async function saveProjectToHistory(input) {
  if (!input?.archiveKey) return null;
  const record = buildRecord(input);
  try {
    await runTx(PROJECTS_STORE, 'readwrite', (store) => store.put(record));
    return summarizeRecord(record);
  } catch {
    return null;
  }
}

/**
 * Rename a saved project in IndexedDB history.
 */
export async function renameSavedProject(archiveKey, newTitle) {
  try {
    const rec = await runTx(PROJECTS_STORE, 'readonly', (store) => store.get(archiveKey));
    if (!rec) return null;
    const trimmed = newTitle.trim();
    const updated = {
      ...rec,
      title: trimmed || rec.title,
      savedAt: Date.now(),
      project: rec.project ? { ...rec.project, title: trimmed || rec.project.title } : rec.project,
    };
    await runTx(PROJECTS_STORE, 'readwrite', (store) => store.put(updated));
    return summarizeRecord(updated);
  } catch {
    return null;
  }
}

/**
 * List lightweight summaries of all locally archived projects, newest first.
 */
export async function listSavedProjects() {
  try {
    const all = (await runTx(PROJECTS_STORE, 'readonly', (store) => store.getAll())) || [];
    return all
      .map(summarizeRecord)
      .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  } catch {
    return [];
  }
}

/**
 * Load a full archived project record (including cached File blobs & all step states) by key.
 */
export async function loadSavedProject(archiveKey) {
  try {
    return await runTx(PROJECTS_STORE, 'readonly', (store) => store.get(archiveKey));
  } catch {
    return null;
  }
}

/**
 * Delete a single project from the archive history.
 */
export async function deleteSavedProject(archiveKey) {
  try {
    await runTx(PROJECTS_STORE, 'readwrite', (store) => store.delete(archiveKey));
  } catch {
    // ignore
  }
}
