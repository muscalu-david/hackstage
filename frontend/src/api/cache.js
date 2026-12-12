// Local browser cache (IndexedDB) for the Archive page.
// Persists:
//  - staged master audio File + video clip Files across multi-step uploads and page reloads
//  - last Live API projectId (restored via GET /api/projects/{id} on reload)
//  - last local demo/mock snapshot so offline sessions survive refreshes too

const DB_NAME = 'droploop-cache-v1';
const STORE = 'kv';
const STATE_KEY = 'archive_state';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function idbDelete(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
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
 * Save current archive cache (files + project snapshot + live project id).
 */
export async function saveArchiveCache({
  liveProjectId = null,
  apiMode = null,
  masterFile = null,
  clipFiles = [],
  project = null,
  variants = [],
}) {
  try {
    const cleanProject = stripBlobUrls(project);
    const cleanVariants = (variants || []).map((v) => ({
      ...v,
      video_url: v.video_url?.startsWith('blob:') ? null : v.video_url || null,
      thumbnail_url: v.thumbnail_url?.startsWith('blob:') ? null : v.thumbnail_url || null,
      shots: (v.shots || []).map((s) => ({
        ...s,
        url: s.url?.startsWith('blob:') ? null : s.url || null,
      })),
    }));

    await idbSet(STATE_KEY, {
      savedAt: Date.now(),
      liveProjectId,
      apiMode,
      masterFile: masterFile || null,
      clipFiles: Array.isArray(clipFiles) ? clipFiles : [],
      project: cleanProject,
      variants: cleanVariants,
    });
  } catch {
    // Ignore storage quota or private-mode restrictions gracefully
  }
}

/**
 * Load cached archive state from IndexedDB.
 */
export async function loadArchiveCache() {
  try {
    return await idbGet(STATE_KEY);
  } catch {
    return null;
  }
}

/**
 * Clear cached archive state from IndexedDB.
 */
export async function clearArchiveCache() {
  try {
    await idbDelete(STATE_KEY);
  } catch {
    // ignore
  }
}
