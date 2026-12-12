// Single HTTP client for DropLoop frontend (all /api calls live here).
// Talks to the FastAPI backend (backend/droploop/api). Backend JSON is camelCase, exactly as
// backend/droploop/models.py defines it; the normalize* functions below turn it into the
// snake_case UI shapes from ../types.js, so components never see the wire format.
// Falls back to ./mock.js when the backend (:8000) is not running.

import {
  RHYTHM_RO,
  SCALE_RO,
  buildLocalPlan,
  mockAnalyze,
  mockCorrectedVariant,
  mockCreateProject,
  mockGenerateVariants,
  mockRunInsights,
} from './mock.js';

export { RHYTHM_RO, SCALE_RO, buildLocalPlan };

export const KIND_RO = {
  live_stage: 'scenă',
  crowd: 'mulțime',
  backstage: 'backstage',
  other: 'altceva',
};

/** Backend pipeline steps (project.progress.step) as shown in the UI. */
const STEP_RO = {
  'master audio': 'Audio din master',
  beats: 'Beat-uri și măsuri',
  hooks: 'Caut hook-ul',
  lyrics: 'Versuri (Whisper)',
  align: 'Aliniez clipurile pe master',
  captions: 'Texte pe limbi',
  render: 'Randez variantele',
  screenshot: 'Citesc screenshot-ul',
  diagnose: 'Diagnostic',
};

/** Backend project.status -> UI job.state */
const STATE = {
  created: 'idle',
  analyzing: 'running',
  rendering: 'running',
  analyzed: 'done',
  done: 'done',
  error: 'failed',
};

const POLL_MS = 2000;
let apiMode = 'live'; // 'live' | 'mock'

/** Corrected variants made by the last insights run, by source variant id. */
const correctedBySource = new Map();

/**
 * Returns whether the active project talks to FastAPI ('live') or local demo mode ('mock').
 * @returns {'live' | 'mock'}
 */
export function getApiMode() {
  return apiMode;
}

/**
 * Sets active project API mode explicitly (used when opening/restoring a saved project).
 * @param {'live' | 'mock'} mode
 */
export function setApiMode(mode) {
  apiMode = mode === 'mock' ? 'mock' : 'live';
}

/**
 * Safely encodes /files/... URLs (handles spaces, parentheses, diacritics in WhatsApp/phone names)
 * without double-encoding already percent-encoded URLs or touching blob: URLs.
 * @param {string | null | undefined} url
 * @returns {string | null}
 */
function safeMediaUrl(url) {
  if (!url) return null;
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  try {
    return encodeURI(decodeURI(url));
  } catch {
    return encodeURI(url);
  }
}

/**
 * Finds the best contiguous master timeline interval where >= 2 lip-synced clips overlap.
 * @param {import('../types.js').Clip[]} clips
 * @returns {{ start: number, end: number, cameras: number } | null}
 */
export function findMulticamWindow(clips = []) {
  const events = [];
  for (const c of clips || []) {
    if (c?.status === 'ok' && c.lip && c.align && c.align.end > c.align.start) {
      events.push([c.align.start, 1], [c.align.end, -1]);
    }
  }
  if (events.length < 4) return null;
  events.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const spans = [];
  let active = 0;
  for (let i = 0; i < events.length - 1; i += 1) {
    active += events[i][1];
    const t0 = events[i][0];
    const t1 = events[i + 1][0];
    if (active >= 2 && t1 > t0 + 0.05) {
      const prev = spans[spans.length - 1];
      if (prev && Math.abs(prev.end - t0) <= 0.05) {
        prev.end = t1;
        prev.cameras = Math.max(prev.cameras, active);
      } else {
        spans.push({ start: t0, end: t1, cameras: active });
      }
    }
  }
  const valid = spans.filter((s) => s.end - s.start >= 2.0);
  if (!valid.length) return null;
  valid.sort((a, b) => b.cameras - a.cameras || (b.end - b.start) - (a.end - a.start));
  return valid[0];
}

/**
 * Formats seconds as M:SS.
 * @param {number} seconds
 * @returns {string}
 */
export function fmt(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Formats view counts compactly (e.g. 18420 -> "18.4K").
 * @param {number | null | undefined} value
 * @returns {string}
 */
export function fmtCompact(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

/**
 * True when the backend is not reachable (so we switch to mock data), as opposed to a real
 * error answered by the backend.
 * @param {unknown} err
 * @returns {boolean}
 */
function isNetworkOrProxyError(err) {
  if (!err || typeof err !== 'object') return false;
  const e = /** @type {{ name?: string, message?: string, status?: number, offline?: boolean, hasJsonBody?: boolean }} */ (err);
  if (e.offline) return true;
  if (e.status === 502 || e.status === 503 || e.status === 504) return true;
  // Vite's dev proxy returns HTTP 500 with an empty/non-JSON body when :8000 refuses connections.
  if (e.status === 500 && !e.hasJsonBody) return true;
  return e.name === 'TypeError' || /Failed to fetch|NetworkError|Load failed/i.test(e.message || '');
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    let hasJsonBody = false;
    let offline = false;
    try {
      const body = await res.json();
      hasJsonBody = true;
      offline = Boolean(body?.offline);
      const d = body?.detail;
      detail = (Array.isArray(d) ? d.map((x) => x.msg).join('; ') : d) || body?.message || detail;
    } catch {
      // ignore non-json error body (e.g. Vite proxy 500 on ECONNREFUSED)
    }
    throw Object.assign(new Error(detail), { status: res.status, hasJsonBody, offline });
  }
  return res.json();
}

function postJson(url, body, signal) {
  return requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal,
  });
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

// ---------------------------------------------------------------------------------------
// Backend JSON (camelCase, models.py) -> UI shapes (snake_case, types.js)
// ---------------------------------------------------------------------------------------

/**
 * @param {any} h backend Hook
 * @param {any[]} words backend LyricWord[]
 * @returns {import('../types.js').Hook}
 */
function normalizeHook(h, words = []) {
  const sung = words.filter((w) => w.start >= h.start && w.start < h.end).map((w) => w.text);
  return {
    id: h.id,
    start: h.start,
    end: h.end,
    score: h.score ?? null,
    reason: h.reason || '',
    lyrics: sung.join(' '),
  };
}

/**
 * @param {any} c backend Clip
 * @returns {import('../types.js').Clip}
 */
function normalizeClip(c) {
  const span = c.masterSpan; // [start, end] on the master, only for lip-synced clips
  let align = null;
  if (span) {
    const good = (c.alignments || []).filter((a) => a.confidence >= 0.6);
    const first = good.reduce(
      (best, a) => (!best || Math.abs(a.masterStart - span[0]) < Math.abs(best.masterStart - span[0]) ? a : best),
      null
    );
    align = {
      clip_id: c.id,
      clip_start: first?.clipStart ?? 0,
      master_start: span[0],
      duration: span[1] - span[0],
      confidence: c.confidence ?? 0,
      start: span[0],
      end: span[1],
    };
  }
  return {
    id: c.id,
    name: c.name,
    url: safeMediaUrl(c.url),
    thumbnail_url: null,
    status: c.status === 'error' ? 'failed' : c.status,
    duration: c.file?.duration ?? undefined,
    width: c.file?.width ?? undefined,
    height: c.file?.height ?? undefined,
    kind: c.kind || 'other',
    shot_scale: c.shotScale || 'medium',
    issues: [],
    description: '',
    conf: c.confidence ?? null,
    lip: Boolean(c.lipSync),
    align,
    error: c.status === 'error' ? 'Fișierul nu a putut fi citit.' : null,
  };
}

/**
 * @param {any} v backend Variant
 * @param {Map<string, import('../types.js').Clip>} clipsById
 * @param {any[]} words
 * @returns {import('../types.js').Variant}
 */
function normalizeVariant(v, clipsById, words = []) {
  const shots = (v.shots || []).map((s) => {
    const clip = clipsById.get(s.clipId);
    return {
      i: s.index,
      clip_start: s.clipStart,
      master_start: s.start,
      duration: s.end - s.start,
      start: s.start,
      end: s.end,
      clip_id: s.clipId,
      clip_name: clip?.name || s.clipId,
      url: clip?.url || null,
      lip: Boolean(s.lipSync),
    };
  });
  return {
    id: v.id,
    name: v.name,
    hook: normalizeHook(v.hook, words),
    lang: (v.lang || 'ro').toUpperCase(),
    first_shot: v.firstShot,
    beats_per_shot: v.beatsPerShot,
    text: v.text || '',
    caption: '',
    hashtags: [],
    params: v.params || '',
    shots,
    video_url: safeMediaUrl(v.outputUrl),
    thumbnail_url: null,
    status: v.outputUrl ? 'ready' : 'rendering',
    corrected: Boolean(v.correctedFrom),
  };
}

/**
 * @param {any} raw backend Project
 * @returns {import('../types.js').Project}
 */
function normalizeProject(raw) {
  const clips = (raw.clips || []).map(normalizeClip);
  const clipsById = new Map(clips.map((c) => [c.id, c]));
  const a = raw.analysis;
  const words = a?.words || [];
  const analysis = a
    ? {
        duration: a.duration,
        bpm: Math.round(a.bpm),
        beats: a.beats || [],
        downbeats: a.downbeats || [],
        peaks: a.peaks || [],
        hooks: (a.hooks || []).map((h) => normalizeHook(h, words)),
        lyrics: a.lyrics || '',
      }
    : null;
  const progress = raw.progress || {};
  return {
    id: raw.id,
    title: raw.title || raw.master?.name || 'DropLoop',
    master: {
      name: raw.master?.name || '',
      url: safeMediaUrl(raw.master?.url),
      duration: raw.master?.duration ?? analysis?.duration,
      bpm: analysis?.bpm,
      peaks: analysis?.peaks,
    },
    clips,
    analysis,
    variants: (raw.variants || []).map((v) => normalizeVariant(v, clipsById, words)),
    job: {
      state: STATE[raw.status] || 'idle',
      stage: STEP_RO[progress.step] || progress.step || '',
      done: progress.done ?? 0,
      total: progress.total || clips.length,
      error: raw.error || null,
    },
    // kept raw for the insights step
    _insights: raw.insights || [],
  };
}

/**
 * @param {any} insight backend Insight
 * @returns {{ metrics: import('../types.js').VideoMetrics, diagnosis: import('../types.js').Diagnosis }}
 */
function normalizeInsight(insight) {
  const m = insight.metrics;
  const next = insight.diagnosis.next;
  return {
    metrics: {
      file: m.file,
      views: m.views ?? null,
      avg_watch: m.avgWatch,
      completion: m.completion,
      drop_at_2s: m.dropAt2s,
      retention: m.retention || [],
      traffic_sources: [],
    },
    diagnosis: {
      problems: insight.diagnosis.problems || [],
      next: {
        first_shot: next.firstShot,
        max_words: next.maxWords,
        beats_per_shot: next.beatsPerShot,
      },
    },
  };
}

// ---------------------------------------------------------------------------------------
// API calls
// ---------------------------------------------------------------------------------------

/**
 * Lists all saved projects stored on disk by the FastAPI backend (GET /api/projects).
 * Returns [] gracefully when the backend is offline.
 * @returns {Promise<Array<{ id: string, title: string, status: string, savedAt: number, masterName: string, clipCount: number, variantCount: number, hasAnalysis: boolean, bpm: number | null, duration: number | null }>>}
 */
export async function listProjects() {
  try {
    const list = await requestJson('/api/projects');
    return Array.isArray(list) ? list : [];
  } catch (err) {
    if (isNetworkOrProxyError(err)) return [];
    return [];
  }
}

/**
 * Renames a backend project in project.json (PATCH /api/projects/{id}).
 * @param {string} projectId
 * @param {string} title
 */
export async function renameProject(projectId, title) {
  try {
    const data = await requestJson(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    return normalizeProject(data);
  } catch (err) {
    if (isNetworkOrProxyError(err)) return null;
    return null;
  }
}

/**
 * Deletes a backend project folder from disk (DELETE /api/projects/{id}).
 * @param {string} projectId
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
export async function deleteProject(projectId) {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    if (res.ok || res.status === 404) return { ok: true };
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = body?.detail || detail;
    } catch {
      // ignore non-json error
    }
    return { ok: false, error: detail };
  } catch (err) {
    if (isNetworkOrProxyError(err)) return { ok: true };
    return { ok: false, error: err?.message || 'Eroare la ștergere' };
  }
}

/**
 * Fetches a media file served under /files/... (or blob:) as a real File object so a saved
 * project archive can bundle all of its videos and audio locally.
 * @param {string | null | undefined} url
 * @param {string} filename
 * @returns {Promise<File | null>}
 */
export async function fetchMediaAsFile(url, filename) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new File([blob], filename || 'media', { type: blob.type || undefined });
  } catch {
    return null;
  }
}

/**
 * Fetches current project state from GET /api/projects/{id}.
 * @param {string} projectId
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../types.js').Project>}
 */
export async function getProject(projectId, signal) {
  const data = await requestJson(`/api/projects/${encodeURIComponent(projectId)}`, { signal });
  apiMode = 'live';
  return normalizeProject(data);
}

/**
 * Polls the project every 2s until its job is no longer running.
 * @param {string} projectId
 * @param {string} failMessage
 * @param {(p: import('../types.js').Project) => void} [onUpdate]
 * @param {AbortSignal} [signal]
 */
async function waitForJob(projectId, failMessage, onUpdate, signal) {
  while (!signal?.aborted) {
    const latest = await getProject(projectId, signal);
    onUpdate?.(latest);
    if (latest.job.state === 'failed') throw new Error(latest.job.error || failMessage);
    if (latest.job.state === 'done') return latest;
    await sleep(POLL_MS, signal);
  }
  throw new DOMException('Aborted', 'AbortError');
}

/**
 * Creates a project from uploaded files (one audio master + video clips), or from the
 * organizers' material in data/samples/ when no files are given.
 * When `projectId` + `replace` are provided, updates that existing project in place.
 * @param {File[] | null} files
 * @param {{ projectId?: string | null, title?: string, replace?: boolean }} [opts]
 * @returns {Promise<import('../types.js').Project>}
 */
export async function createProject(files, opts = {}) {
  const form = new FormData();
  if (opts.projectId) form.append('project_id', opts.projectId);
  if (opts.title) form.append('title', opts.title);
  if (opts.replace) form.append('replace', 'true');

  if (files && files.length > 0) {
    // by extension first: WhatsApp voice/audio exports are mp3 named .mpeg (browser says video/mpeg)
    const isAudio = (f) =>
      /\.(wav|mp3|mpeg|mpga|flac|m4a|aac|ogg|opus|aif|aiff)$/i.test(f.name) || f.type?.startsWith('audio/');
    const master = files.find(isAudio);
    if (!master) throw new Error('Adaugă și masterul de studio (un fișier audio).');
    form.append('master', master);
    for (const f of files) if (f !== master && !isAudio(f)) form.append('clips', f);
  } else {
    form.append('sample', 'true');
  }

  const isSampleCall = !files || files.length === 0;
  try {
    const data = await requestJson('/api/projects', { method: 'POST', body: form });
    apiMode = 'live';
    return normalizeProject(data);
  } catch (err) {
    const status = /** @type {{ status?: number }} */ (err)?.status;
    // Fall back cleanly to local demo engine when backend is offline OR when data/samples/ has no sample videos yet.
    if (isNetworkOrProxyError(err) || (isSampleCall && status === 400)) {
      apiMode = 'mock';
      const mockProj = mockCreateProject(files);
      if (opts.title) mockProj.title = opts.title;
      return mockProj;
    }
    throw err;
  }
}

/**
 * Starts analysis and polls until complete.
 * @param {import('../types.js').Project} project
 * @param {(updated: import('../types.js').Project) => void} [onUpdate]
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../types.js').Project>}
 */
export async function analyzeProject(project, onUpdate, signal) {
  if (apiMode === 'mock' || project?.id === 'demo') {
    apiMode = 'mock';
    return mockAnalyze(project, onUpdate, signal);
  }
  try {
    await postJson(`/api/projects/${encodeURIComponent(project.id)}/analyze`, {}, signal);
  } catch (err) {
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockAnalyze(project, onUpdate, signal);
    }
    throw err;
  }
  return waitForJob(project.id, 'Analiza a eșuat pe server.', onUpdate, signal);
}

/**
 * Renders N variants in the selected languages and polls until they are ready.
 * @param {import('../types.js').Project} project
 * @param {{
 *   count: number,
 *   langs: string[],
 *   hookOverride?: import('../types.js').Hook | null,
 *   quality?: 'preview' | 'export',
 *   lipsyncOnly?: boolean,
 *   audioMode?: 'studio' | 'blend' | 'raw_drop',
 *   rawAudioMix?: number,
 *   clipIds?: string[] | null,
 *   pace?: 'auto' | 'fast' | 'balanced' | 'smooth',
 *   multicam?: boolean,
 *   dropAt?: number,
 *   crossfade?: number,
 *   fadeDirection?: 'raw_to_studio' | 'studio_to_raw',
 *   vibe?: string,
 *   context?: string,
 * }} opts
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../types.js').Variant[]>}
 */
export async function generateVariants(project, opts, signal) {
  if (apiMode === 'mock' || project?.id === 'demo') {
    apiMode = 'mock';
    return mockGenerateVariants(project, opts, signal);
  }
  const hook = opts.hookOverride;
  const payload = {
    count: opts.count,
    langs: opts.langs.map((l) => l.toLowerCase()),
    export: opts.quality === 'export',
    lipsync_only: Boolean(opts.lipsyncOnly),
    audio_mode: opts.audioMode || 'studio',
    raw_audio_mix: Number(opts.rawAudioMix ?? 0),
    clip_ids: opts.clipIds && opts.clipIds.length > 0 ? opts.clipIds : null,
    pace: opts.pace || 'auto',
    multicam: Boolean(opts.multicam),
    drop_at: Number(opts.dropAt ?? 2.5),
    crossfade: Number(opts.crossfade ?? 0.4),
    fade_direction: opts.fadeDirection || 'raw_to_studio',
    vibe: opts.vibe || 'auto',
    context: (opts.context || '').trim(),
    hook: hook ? { id: hook.id ?? null, start: hook.start, end: hook.end } : null,
  };
  try {
    await postJson(`/api/projects/${encodeURIComponent(project.id)}/render`, payload, signal);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockGenerateVariants(project, opts, signal);
    }
    throw err;
  }
  correctedBySource.clear();
  const latest = await waitForJob(project.id, 'Randarea a eșuat pe server.', undefined, signal);
  return latest.variants;
}

/**
 * Cancels an in-progress render job on the backend and unlocks the project immediately.
 * @param {string} projectId
 * @returns {Promise<import('../types.js').Project | null>}
 */
export async function cancelRender(projectId) {
  if (apiMode === 'mock' || !projectId || projectId === 'demo') return null;
  try {
    const raw = await postJson(`/api/projects/${encodeURIComponent(projectId)}/cancel`, {});
    return normalizeProject(raw);
  } catch {
    return null;
  }
}

/**
 * Uploads a TikTok Studio screenshot of `variant` (or uses the sample screenshot when `file`
 * is null). The backend reads the metrics, diagnoses them and renders the corrected variant
 * in one job; the corrected variant is kept for generateCorrectedVariant().
 * @param {import('../types.js').Project} project
 * @param {import('../types.js').Variant} variant
 * @param {File | null} file
 * @returns {Promise<{ metrics: import('../types.js').VideoMetrics, diagnosis: import('../types.js').Diagnosis }>}
 */
export async function runInsights(project, variant, file) {
  if (apiMode === 'mock' || !project?.id || project.id === 'demo') {
    apiMode = 'mock';
    return mockRunInsights(variant, file);
  }
  const form = new FormData();
  form.append('variant_id', variant.id);
  if (file) form.append('screenshot', file);
  else form.append('sample', 'true');

  try {
    await requestJson(`/api/projects/${encodeURIComponent(project.id)}/insights`, {
      method: 'POST',
      body: form,
    });
  } catch (err) {
    const status = /** @type {{ status?: number }} */ (err)?.status;
    if (isNetworkOrProxyError(err) || (!file && status === 400)) {
      apiMode = 'mock';
      return mockRunInsights(variant, file);
    }
    throw err;
  }
  const latest = await waitForJob(project.id, 'Nu s-a putut analiza screenshot-ul.');
  const insight = [...latest._insights].reverse().find((i) => i.variantId === variant.id);
  if (!insight) throw new Error('Serverul nu a întors niciun diagnostic.');
  const corrected = latest.variants.find((v) => v.id === insight.correctedId);
  if (corrected) correctedBySource.set(variant.id, corrected);
  return normalizeInsight(insight);
}

/**
 * The variant corrected after the diagnosis. The backend already rendered it during
 * runInsights(); this returns it (or finds it in the project).
 * @param {import('../types.js').Project | null} project
 * @param {import('../types.js').Variant} variant
 * @param {import('../types.js').NextVariantParams} next
 * @param {number} index
 * @returns {Promise<import('../types.js').Variant>}
 */
export async function generateCorrectedVariant(project, variant, next, index) {
  if (apiMode === 'mock' || !project?.id || project.id === 'demo') {
    apiMode = 'mock';
    return mockCorrectedVariant(project, variant, next, index);
  }
  const cached = correctedBySource.get(variant.id);
  if (cached) return cached;
  const latest = await getProject(project.id);
  const made = latest.variants.filter((v) => v.corrected);
  const fromThis = latest._insights
    .filter((i) => i.variantId === variant.id)
    .map((i) => made.find((v) => v.id === i.correctedId))
    .filter(Boolean);
  if (!fromThis.length) throw new Error('Rulează întâi diagnosticul pe un screenshot.');
  return fromThis[fromThis.length - 1];
}
