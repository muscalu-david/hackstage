// Local browser cache (IndexedDB) for DropLoop:
//  - active archive state (staged files + current project)
//  - multi-project history so users can archive old projects and switch back anytime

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

/**
 * Save active workspace state (staged files + active project snapshot).
 */
export async function saveArchiveCache({
  archiveKey = null,
  liveProjectId = null,
  apiMode = null,
  masterFile = null,
  clipFiles = [],
  project = null,
  variants = [],
}) {
  try {
    await runTx(KV_STORE, 'readwrite', (store) =>
      store.put(
        {
          savedAt: Date.now(),
          archiveKey,
          liveProjectId,
          apiMode,
          masterFile: masterFile || null,
          clipFiles: Array.isArray(clipFiles) ? clipFiles : [],
          project: stripBlobUrls(project),
          variants: stripVariantBlobUrls(variants),
        },
        ACTIVE_KEY
      )
    );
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
 * Save (or update) a project entry in the multi-project archive history.
 */
export async function saveProjectToHistory({
  archiveKey,
  liveProjectId = null,
  apiMode = null,
  masterFile = null,
  clipFiles = [],
  project = null,
  variants = [],
}) {
  if (!archiveKey) return null;
  const cleanProject = stripBlobUrls(project);
  const cleanVariants = stripVariantBlobUrls(variants);
  const clipCount = Math.max(cleanProject?.clips?.length || 0, (clipFiles || []).length);
  const masterName = cleanProject?.master?.name || masterFile?.name || '';
  const title = cleanProject?.title || masterName.replace(/\.[^.]+$/, '') || 'Proiect fără titlu';

  const record = {
    archiveKey,
    title,
    savedAt: Date.now(),
    liveProjectId,
    apiMode: apiMode || 'mock',
    masterName,
    clipCount,
    variantCount: cleanVariants.length,
    bpm: cleanProject?.analysis?.bpm || null,
    duration: cleanProject?.analysis?.duration || null,
    hasAnalysis: Boolean(cleanProject?.analysis),
    masterFile: masterFile || null,
    clipFiles: Array.isArray(clipFiles) ? clipFiles : [],
    project: cleanProject,
    variants: cleanVariants,
  };

  try {
    await runTx(PROJECTS_STORE, 'readwrite', (store) => store.put(record));
    return summarizeRecord(record);
  } catch {
    return null;
  }
}

function summarizeRecord(r) {
  return {
    archiveKey: r.archiveKey,
    title: r.title,
    savedAt: r.savedAt,
    liveProjectId: r.liveProjectId,
    apiMode: r.apiMode,
    masterName: r.masterName,
    clipCount: r.clipCount,
    variantCount: r.variantCount,
    bpm: r.bpm,
    duration: r.duration,
    hasAnalysis: r.hasAnalysis,
  };
}

/**
 * List lightweight summaries of all archived projects, newest first.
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
 * Load a full archived project record (including cached File blobs) by key.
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
