// Single HTTP client for DropLoop frontend (all /api calls live here).
// Automatically falls back to ./mock.js when the FastAPI backend (:8000) is not running.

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

const POLL_MS = 2000;
let apiMode = 'live'; // 'live' | 'mock'

/**
 * Returns whether the last request talked to FastAPI ('live') or fell back to mock data ('mock').
 * @returns {'live' | 'mock'}
 */
export function getApiMode() {
  return apiMode;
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
 * @param {unknown} err
 * @returns {boolean}
 */
function isNetworkOrProxyError(err) {
  if (!err || typeof err !== 'object') return false;
  const e = /** @type {{ name?: string, message?: string, status?: number, offline?: boolean, hasJsonBody?: boolean }} */ (err);
  if (e.offline) return true;
  if (e.status === 502 || e.status === 503 || e.status === 504 || e.status === 404) return true;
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
      detail = body?.detail || body?.message || detail;
    } catch {
      // ignore non-json error body (e.g. Vite proxy 500 on ECONNREFUSED)
    }
    throw Object.assign(new Error(detail), {
      status: res.status,
      hasJsonBody,
      offline,
    });
  }
  return res.json();
}

/**
 * Normalizes a Clip from backend snake_case / camelCase into the shared frontend shape.
 * @param {any} raw
 * @returns {import('../types.js').Clip}
 */
function normalizeClip(raw) {
  const alignRaw = raw.align || raw.alignment || null;
  const align = alignRaw
    ? {
        clip_id: alignRaw.clip_id ?? raw.id,
        clip_start: alignRaw.clip_start ?? 0,
        master_start: alignRaw.master_start ?? alignRaw.start ?? 0,
        duration: alignRaw.duration ?? Math.max(0, (alignRaw.end ?? 0) - (alignRaw.start ?? 0)),
        confidence: alignRaw.confidence ?? raw.conf ?? raw.confidence ?? 0,
        start: alignRaw.master_start ?? alignRaw.start ?? 0,
        end: alignRaw.end ?? (alignRaw.master_start ?? alignRaw.start ?? 0) + (alignRaw.duration ?? 0),
      }
    : null;
  const conf = raw.conf ?? raw.confidence ?? align?.confidence ?? null;
  const lip = raw.lip ?? (conf != null && conf >= 0.6);

  return {
    id: raw.id,
    name: raw.name || raw.filename || raw.id,
    url: raw.url || raw.mezz_url || raw.video_url || null,
    thumbnail_url: raw.thumbnail_url || raw.thumb_url || null,
    status: raw.status || 'ok',
    duration: raw.duration,
    width: raw.width,
    height: raw.height,
    has_audio: raw.has_audio,
    kind: raw.kind || 'other',
    shot_scale: raw.shot_scale || raw.shotScale || 'medium',
    performer_visible: raw.performer_visible,
    quality: raw.quality,
    issues: raw.issues || [],
    description: raw.description || '',
    conf,
    lip,
    align,
    error: raw.error || null,
  };
}

/**
 * Normalizes a Shot from backend response.
 * @param {any} s
 * @param {number} idx
 * @returns {import('../types.js').Shot}
 */
function normalizeShot(s, idx) {
  const start = s.master_start ?? s.start ?? 0;
  const duration = s.duration ?? Math.max(0, (s.end ?? start) - start);
  return {
    i: s.i ?? idx,
    clip_start: s.clip_start ?? 0,
    master_start: start,
    duration,
    start,
    end: s.end ?? start + duration,
    clip_id: s.clip_id ?? s.clipId ?? '',
    clip_name: s.clip_name ?? s.clipName ?? '',
    url: s.url ?? null,
    lip: !!(s.lip ?? s.is_lipsync),
  };
}

/**
 * Normalizes a Variant from backend response.
 * @param {any} v
 * @param {number} idx
 * @returns {import('../types.js').Variant}
 */
function normalizeVariant(v, idx) {
  const firstShot = v.first_shot || v.firstShot || 'close_up';
  const beatsPerShot = v.beats_per_shot || v.beatsPerShot || 2;
  const lang = (v.lang || 'RO').toUpperCase();
  const shots = Array.isArray(v.shots) ? v.shots.map(normalizeShot) : [];
  const params =
    v.params ||
    `shot 1: ${SCALE_RO[firstShot] || firstShot} · tăieturi ${RHYTHM_RO[beatsPerShot] || `${beatsPerShot} beat-uri`}`;

  return {
    id: v.id || `v${idx + 1}`,
    name: v.name || `V${idx + 1}`,
    hook: v.hook,
    lang,
    first_shot: firstShot,
    beats_per_shot: beatsPerShot,
    text: v.text || v.overlay_text || '',
    caption: v.caption || v.description || '',
    hashtags: Array.isArray(v.hashtags) ? v.hashtags : [],
    params,
    shots,
    video_url: v.video_url || v.videoUrl || v.output_url || null,
    thumbnail_url: v.thumbnail_url || v.thumb_url || null,
    status: v.status || 'ready',
    corrected: !!v.corrected,
  };
}

/**
 * Normalizes a Project from backend response.
 * @param {any} raw
 * @returns {import('../types.js').Project}
 */
function normalizeProject(raw) {
  const clips = Array.isArray(raw.clips) ? raw.clips.map(normalizeClip) : [];
  const master = raw.master || { name: 'master.wav', url: null };
  const analysisRaw = raw.analysis || (raw.hooks?.length ? {
    duration: master.duration || raw.duration || 0,
    bpm: raw.beat_grid?.bpm || raw.bpm || master.bpm || 120,
    beats: raw.beat_grid?.beats || [],
    downbeats: raw.beat_grid?.downbeats || [],
    peaks: master.peaks || raw.peaks || [],
    hooks: raw.hooks,
    lyrics: raw.lyrics || raw.hooks[0]?.lyrics || '',
  } : null);

  const analysis = analysisRaw
    ? {
        duration: analysisRaw.duration || master.duration || 180,
        bpm: Math.round(analysisRaw.bpm || master.bpm || 120),
        beats: analysisRaw.beats || [],
        downbeats: analysisRaw.downbeats || [],
        peaks: analysisRaw.peaks || master.peaks || [],
        hooks: (analysisRaw.hooks || []).map((h, i) => ({
          id: h.id || `h${i + 1}`,
          start: h.start,
          end: h.end,
          score: h.score ?? null,
          reason: h.reason || '',
          lyrics: h.lyrics || '',
        })),
        lyrics: analysisRaw.lyrics || analysisRaw.hooks?.[0]?.lyrics || '',
      }
    : null;

  const jobRaw = raw.job || {};
  const job = {
    state: jobRaw.state || jobRaw.status || (analysis ? 'done' : 'idle'),
    stage: jobRaw.stage || jobRaw.message || '',
    done: jobRaw.done ?? clips.filter((c) => c.status === 'ok' || c.status === 'failed').length,
    total: jobRaw.total ?? clips.length,
    error: jobRaw.error || null,
  };

  return {
    id: raw.id || raw.project_id || 'demo',
    title: raw.title || raw.name || master.name || 'DropLoop Project',
    master: {
      name: master.name || 'master.wav',
      url: master.url || master.audio_url || null,
      duration: master.duration || analysis?.duration,
      bpm: master.bpm || analysis?.bpm,
      peaks: master.peaks || analysis?.peaks,
    },
    clips,
    analysis,
    variants: Array.isArray(raw.variants) ? raw.variants.map(normalizeVariant) : [],
    job,
  };
}

/**
 * Normalizes VideoMetrics + Diagnosis from backend insights response.
 * @param {any} raw
 * @returns {{ metrics: import('../types.js').VideoMetrics, diagnosis: import('../types.js').Diagnosis, corrected_variant?: import('../types.js').Variant }}
 */
function normalizeInsights(raw) {
  const m = raw.metrics || raw;
  const d = raw.diagnosis || raw.diag || { problems: [], next: {} };
  const next = d.next || d.next_params || {};

  return {
    metrics: {
      file: m.file || m.filename || 'screenshot.png',
      views: m.views ?? 0,
      avg_watch: m.avg_watch ?? m.avgWatch ?? 0,
      completion: m.completion ?? m.completion_rate ?? 0,
      drop_at_2s: m.drop_at_2s ?? m.dropAt2s ?? 0,
      retention: Array.isArray(m.retention) ? m.retention : [],
      traffic_sources: Array.isArray(m.traffic_sources) ? m.traffic_sources : [],
    },
    diagnosis: {
      problems: Array.isArray(d.problems) ? d.problems : [],
      next: {
        first_shot: next.first_shot || next.firstShot || 'close_up',
        max_words: next.max_words ?? next.maxWords ?? 5,
        beats_per_shot: next.beats_per_shot ?? next.beatsPerShot ?? 2,
        hook_id: next.hook_id || next.hookId,
        text_style: next.text_style || next.textStyle,
      },
    },
    corrected_variant: raw.corrected_variant ? normalizeVariant(raw.corrected_variant, 0) : undefined,
  };
}

/**
 * Creates a project from uploaded files or loads the sample project.
 * @param {File[] | null} files
 * @returns {Promise<import('../types.js').Project>}
 */
export async function createProject(files) {
  const form = new FormData();
  if (files && files.length > 0) {
    for (const f of files) {
      const isAudio = f.type?.startsWith('audio/') || /\.(wav|mp3|flac|m4a|aiff)$/i.test(f.name);
      if (isAudio) form.append('master', f);
      else form.append('clips', f);
    }
  } else {
    form.append('sample', 'true');
  }

  try {
    const data = await requestJson('/api/projects', { method: 'POST', body: form });
    apiMode = 'live';
    return normalizeProject(data);
  } catch (err) {
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockCreateProject(files);
    }
    throw err;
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
 * Starts analysis and polls GET /api/projects/{id} every 2s until complete.
 * @param {import('../types.js').Project} project
 * @param {(updated: import('../types.js').Project) => void} [onUpdate]
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../types.js').Project>}
 */
export async function analyzeProject(project, onUpdate, signal) {
  if (apiMode === 'mock') {
    return mockAnalyze(project, onUpdate, signal);
  }

  try {
    await requestJson(`/api/projects/${encodeURIComponent(project.id)}/analyze`, {
      method: 'POST',
      signal,
    });
  } catch (err) {
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockAnalyze(project, onUpdate, signal);
    }
    throw err;
  }

  while (!signal?.aborted) {
    const latest = await getProject(project.id, signal);
    onUpdate?.(latest);
    if (latest.job?.state === 'failed') {
      throw new Error(latest.job.error || 'Analiza a eșuat pe server.');
    }
    if (latest.job?.state === 'done' || latest.analysis) {
      return latest;
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, POLL_MS);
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
  throw new DOMException('Aborted', 'AbortError');
}

/**
 * Requests rendering of N variants in selected languages and polls until ready.
 * @param {import('../types.js').Project} project
 * @param {{ count: number, langs: string[], hookOverride?: import('../types.js').Hook | null, quality?: 'preview' | 'export' }} opts
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../types.js').Variant[]>}
 */
export async function generateVariants(project, opts, signal) {
  if (apiMode === 'mock') {
    return mockGenerateVariants(project, opts);
  }

  const payload = {
    count: opts.count,
    langs: opts.langs.map((l) => l.toLowerCase()),
    quality: opts.quality || 'preview',
    hook: opts.hookOverride
      ? { id: opts.hookOverride.id, start: opts.hookOverride.start, end: opts.hookOverride.end }
      : null,
  };

  try {
    await requestJson(`/api/projects/${encodeURIComponent(project.id)}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockGenerateVariants(project, opts);
    }
    throw err;
  }

  while (!signal?.aborted) {
    const latest = await getProject(project.id, signal);
    if (latest.job?.state === 'failed') {
      throw new Error(latest.job.error || 'Randarea a eșuat pe server.');
    }
    if (latest.job?.state === 'done') {
      const list = await requestJson(`/api/projects/${encodeURIComponent(project.id)}/variants`, { signal });
      return (Array.isArray(list) ? list : list.variants || []).map(normalizeVariant);
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, POLL_MS);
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
  throw new DOMException('Aborted', 'AbortError');
}

/**
 * Uploads a TikTok Studio screenshot and receives extracted metrics + AI diagnosis.
 * @param {import('../types.js').Project} project
 * @param {import('../types.js').Variant} variant
 * @param {File | null} file
 * @returns {Promise<{ metrics: import('../types.js').VideoMetrics, diagnosis: import('../types.js').Diagnosis, corrected_variant?: import('../types.js').Variant }>}
 */
export async function runInsights(project, variant, file) {
  if (apiMode === 'mock' || !project?.id) {
    apiMode = 'mock';
    return mockRunInsights(variant, file);
  }

  const form = new FormData();
  form.append('variant_id', variant.id);
  if (file) form.append('screenshot', file);
  else form.append('sample', 'true');

  try {
    const data = await requestJson(`/api/projects/${encodeURIComponent(project.id)}/insights`, {
      method: 'POST',
      body: form,
    });
    return normalizeInsights(data);
  } catch (err) {
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockRunInsights(variant, file);
    }
    throw err;
  }
}

/**
 * Generates a corrected variant based on diagnosis parameters.
 * @param {import('../types.js').Project | null} project
 * @param {import('../types.js').Variant} variant
 * @param {import('../types.js').NextVariantParams} next
 * @param {number} index
 * @returns {Promise<import('../types.js').Variant>}
 */
export async function generateCorrectedVariant(project, variant, next, index) {
  if (apiMode === 'mock' || !project?.id) {
    apiMode = 'mock';
    return mockCorrectedVariant(project, variant, next, index);
  }

  const payload = {
    count: 1,
    langs: [(variant.lang || 'RO').toLowerCase()],
    quality: 'preview',
    source_variant_id: variant.id,
    overrides: next,
  };

  try {
    await requestJson(`/api/projects/${encodeURIComponent(project.id)}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    // Poll until render job completes and grab newest variant
    for (let attempt = 0; attempt < 90; attempt++) {
      const latest = await getProject(project.id);
      if (latest.job?.state === 'failed') {
        throw new Error(latest.job.error || 'Randarea variantei corectate a eșuat.');
      }
      if (latest.job?.state === 'done') {
        const list = await requestJson(`/api/projects/${encodeURIComponent(project.id)}/variants`);
        const variants = (Array.isArray(list) ? list : list.variants || []).map(normalizeVariant);
        const newest = variants[variants.length - 1];
        if (newest) return { ...newest, corrected: true };
        break;
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    throw new Error('Timeout la randarea variantei corectate.');
  } catch (err) {
    if (isNetworkOrProxyError(err)) {
      apiMode = 'mock';
      return mockCorrectedVariant(project, variant, next, index);
    }
    throw err;
  }
}
