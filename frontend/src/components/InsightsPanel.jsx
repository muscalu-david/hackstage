import { useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../api/client.js';

const FALLBACK_VARIANT = {
  id: 'v0',
  name: 'Variantă de test (fără proiect)',
  lang: 'RO',
  first_shot: 'wide',
  beats_per_shot: 2,
  text: 'POV: ai prins refrenul ăsta live la concert',
  hook: { id: 'h1', start: 62, end: 78, score: 0.91, reason: '' },
  params: 'shot 1: plan larg · tăieturi pe 2 beat-uri',
  shots: [],
};

export default function InsightsPanel({
  project,
  stagedClips = [],
  variants,
  mode,
  savedState,
  onStateChange,
  onCorrected,
  onInspectVariant,
  onInsightsDone,
}) {
  // Build raw-clip targets from both analyzed project.clips and locally staged clips
  const stagedPreviewUrls = useMemo(() => {
    const map = new Map();
    for (const f of stagedClips || []) {
      map.set(`${f.name}:${f.size}`, URL.createObjectURL(f));
    }
    return map;
  }, [stagedClips]);

  useEffect(() => {
    return () => {
      for (const u of stagedPreviewUrls.values()) URL.revokeObjectURL(u);
    };
  }, [stagedPreviewUrls]);

  const rawClipTargets = useMemo(() => {
    const defaultHook =
      project?.analysis?.hooks?.[0] || { id: 'h1', start: 0, end: 15, score: null, reason: '' };
    const targets = [];
    const seenNames = new Set();

    for (const c of project?.clips || []) {
      if (c.status === 'failed') continue;
      seenNames.add(c.name);
      const stagedMatch = (stagedClips || []).find((f) => f.name === c.name);
      const fallbackUrl = stagedMatch ? stagedPreviewUrls.get(`${stagedMatch.name}:${stagedMatch.size}`) : null;
      targets.push({
        id: `clip:${c.id}`,
        clip_id: c.id,
        is_raw_clip: true,
        name: c.name,
        lang: 'RO',
        first_shot: c.shot_scale || 'wide',
        beats_per_shot: 2,
        text: 'POV: ai prins refrenul ăsta live',
        hook: defaultHook,
        params: `clip inițial · ${api.KIND_RO[c.kind] || 'video'} · ${api.SCALE_RO[c.shot_scale] || 'plan mediu'}`,
        video_url: c.url || fallbackUrl || null,
        shots: [],
      });
    }

    for (const f of stagedClips || []) {
      if (seenNames.has(f.name)) continue;
      targets.push({
        id: `clip:staged_${f.name}`,
        clip_id: f.name,
        is_raw_clip: true,
        name: f.name,
        lang: 'RO',
        first_shot: 'wide',
        beats_per_shot: 2,
        text: 'POV: ai prins refrenul ăsta live',
        hook: defaultHook,
        params: 'clip inițial (neanalizat)',
        video_url: stagedPreviewUrls.get(`${f.name}:${f.size}`) || null,
        shots: [],
      });
    }

    return targets;
  }, [project, stagedClips, stagedPreviewUrls]);

  const allTargets = useMemo(() => {
    const combined = [...variants, ...rawClipTargets];
    return combined.length > 0 ? combined : [FALLBACK_VARIANT];
  }, [variants, rawClipTargets]);

  const variantId =
    (savedState?.variantId && allTargets.some((v) => v.id === savedState.variantId) && savedState.variantId) ||
    variants[1]?.id ||
    allTargets[0].id;
  const shotFile = savedState?.shotFile || null;
  const shotName = savedState?.shotName || null;
  const metrics = savedState?.metrics || null;
  const diag = savedState?.diag || null;
  const corrected = savedState?.correctedVariant || null;

  const [error, setError] = useState(null);
  const [state, setState] = useState(metrics ? 'done' : 'idle'); // idle | reading | done | rendering
  const input = useRef(null);

  const shotUrl = useMemo(() => (shotFile ? URL.createObjectURL(shotFile) : null), [shotFile]);

  useEffect(() => {
    return () => {
      if (shotUrl) URL.revokeObjectURL(shotUrl);
    };
  }, [shotUrl]);

  useEffect(() => {
    if (state !== 'reading' && state !== 'rendering') {
      setState(metrics ? 'done' : 'idle');
    }
  }, [metrics]); // eslint-disable-line react-hooks/exhaustive-deps

  const target = allTargets.find((v) => v.id === variantId) || allTargets[0];

  const emit = (patch) => {
    onStateChange?.({
      variantId,
      shotFile,
      shotName,
      metrics,
      diag,
      correctedVariant: corrected,
      ...patch,
    });
  };

  async function run(file) {
    if (!target) return;
    const nextShotName = file ? file.name : 'tiktok_studio_sample.png';
    emit({
      variantId: target.id,
      shotFile: file || null,
      shotName: nextShotName,
      metrics: null,
      diag: null,
      correctedVariant: null,
    });
    setError(null);
    setState('reading');

    try {
      const res = await api.runInsights(project, target, file);
      emit({
        variantId: target.id,
        shotFile: file || null,
        shotName: nextShotName,
        metrics: res.metrics,
        diag: res.diagnosis,
        correctedVariant: null,
      });
      setState('done');
      onInsightsDone?.();
    } catch (err) {
      setError(err.message || 'Nu s-a putut analiza screenshot-ul.');
      setState('idle');
    }
  }

  async function fix() {
    if (!target || !diag) return;
    setError(null);
    setState('rendering');
    try {
      const v = await api.generateCorrectedVariant(project, target, diag.next, variants.length + 1);
      emit({ correctedVariant: v });
      onCorrected(v);
      setState('done');
    } catch (err) {
      setError(err.message || 'Nu s-a putut genera varianta corectată.');
      setState('done');
    }
  }

  function reset(nextVariantId = variantId) {
    emit({
      variantId: nextVariantId,
      shotFile: null,
      shotName: null,
      metrics: null,
      diag: null,
      correctedVariant: null,
    });
    setError(null);
    setState('idle');
    if (input.current) input.current.value = '';
  }

  const retention = metrics?.retention || [];
  const maxSec = Math.max(4, ...retention.map(([s]) => s));
  const chartPoints = retention.map(([s, p]) => {
    const x = (s / maxSec) * 400;
    const y = 110 - Math.max(0, Math.min(100, p));
    return { s, p, x, y };
  });
  const polylinePts = chartPoints.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
  const areaPts = chartPoints.length
    ? `0,110 ${polylinePts} ${chartPoints[chartPoints.length - 1].x.toFixed(1)},110`
    : '';
  const x2s = (Math.min(2, maxSec) / maxSec) * 400;

  // Keep corrected card synced with latest URL from `variants` list if available
  const resolvedCorrected =
    (corrected && variants.find((v) => v.id === corrected.id)) || corrected;
  const correctedFirstShot = resolvedCorrected?.shots?.[0];

  return (
    <section id="section-insights" className="panel fade-in">
      <div className="panel-head">
        <h2 className="h2">Insights din TikTok Studio</h2>
        <span className="chip">{mode === 'live' ? 'AI Vision · Live' : 'Demo local'}</span>
      </div>

      {error && <div className="alert-err">{error}</div>}

      <div className="row">
        <div style={{ flex: '1 1 240px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="lbl" htmlFor="vsel">
            Video analizat (variantă sau clip inițial)
          </label>
          <select
            id="vsel"
            value={variantId}
            onChange={(e) => reset(e.target.value)}
            className="select"
          >
            {variants.length > 0 && (
              <optgroup label="Variante generate">
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.lang}
                  </option>
                ))}
              </optgroup>
            )}
            {rawClipTargets.length > 0 && (
              <optgroup label="Clipuri inițiale din proiect">
                {rawClipTargets.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · clip inițial
                  </option>
                ))}
              </optgroup>
            )}
            {variants.length === 0 && rawClipTargets.length === 0 && (
              <option value={FALLBACK_VARIANT.id}>{FALLBACK_VARIANT.name}</option>
            )}
          </select>

          {target?.video_url && (
            <div className="box" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10 }}>
              <div className="clip-thumb">
                <video
                  src={target.video_url}
                  muted
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.1;
                  }}
                />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="clip-name" style={{ fontSize: 13 }}>{target.name}</div>
                <div className="muted" style={{ fontSize: 11 }}>{target.params}</div>
              </div>
              <span className={`chip ${target.is_raw_clip ? 'broll' : 'lip'}`}>
                {target.is_raw_clip ? 'Inițial' : target.lang}
              </span>
            </div>
          )}

          <div
            className="drop"
            style={{
              flexDirection: 'column',
              justifyContent: 'center',
              aspectRatio: '3 / 4',
              maxHeight: 300,
              textAlign: 'center',
              overflow: 'hidden',
              position: 'relative',
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) run(f);
            }}
          >
            {shotName ? (
              shotUrl ? (
                <img
                  src={shotUrl}
                  alt="Screenshot încărcat"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              ) : (
                <div style={{ padding: 12 }}>
                  <div className="chip" style={{ marginBottom: 8 }}>
                    Screenshot demo
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {shotName}
                  </div>
                </div>
              )
            ) : (
              <>
                <div className="muted">Trage screenshot-ul din TikTok Studio</div>
                <button type="button" className="btn" onClick={() => input.current.click()}>
                  Alege imagine
                </button>
                <button type="button" className="btn small" onClick={() => run(null)}>
                  Folosește exemplul
                </button>
              </>
            )}
            <input
              ref={input}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => e.target.files[0] && run(e.target.files[0])}
            />
          </div>

          {shotName && (
            <button type="button" className="btn small" onClick={() => reset(variantId)}>
              Alt screenshot
            </button>
          )}
        </div>

        <div style={{ flex: '2 1 360px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {state === 'reading' && (
            <div className="box" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="spin" />
              AI citește screenshot-ul și diagnostichează videoclipul…
            </div>
          )}

          {metrics && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: 12 }}>
                <Stat label="Vizualizări" value={api.fmtCompact(metrics.views)} />
                <Stat label="Timp mediu" value={`${String(metrics.avg_watch).replace('.', ',')} s`} />
                <Stat label="Vizionat complet" value={`${metrics.completion}%`} />
                <Stat label="Pleacă la 2 s" value={`${metrics.drop_at_2s}%`} accent />
              </div>

              <div className="box">
                <div className="lbl" style={{ marginBottom: 8 }}>
                  Curba de retenție (0 s – {maxSec} s)
                </div>
                <svg viewBox="0 0 400 128" style={{ width: '100%', height: 132 }} role="img" aria-label="Curba de retenție">
                  <line x1="0" y1="110" x2="400" y2="110" stroke="#33373f" />
                  <line x1="0" y1="60" x2="400" y2="60" stroke="#262a31" strokeDasharray="3 4" />
                  <line x1={x2s} y1="0" x2={x2s} y2="110" stroke="var(--accent)" strokeDasharray="4 4" />
                  {areaPts && <polygon points={areaPts} fill="#6ea8fe1f" />}
                  {polylinePts && <polyline points={polylinePts} fill="none" stroke="var(--broll)" strokeWidth="3" />}
                  {chartPoints.map((pt) => (
                    <circle key={pt.s} cx={pt.x} cy={pt.y} r="3" fill="var(--broll)" />
                  ))}
                  <text x={Math.min(x2s + 8, 290)} y="16" fill="var(--accent-text)" fontSize="12" fontWeight="600">
                    2 s: −{metrics.drop_at_2s}%
                  </text>
                  <text x="4" y="124" fill="#9ba1ab" fontSize="10">0 s</text>
                  <text x="372" y="124" fill="#9ba1ab" fontSize="10">{maxSec} s</text>
                </svg>
              </div>

              {metrics.traffic_sources?.length > 0 && (
                <div className="box">
                  <div className="lbl" style={{ marginBottom: 8 }}>
                    Surse de trafic
                  </div>
                  <div className="chips">
                    {metrics.traffic_sources.map((ts) => (
                      <span key={ts.source} className="chip">
                        {ts.source}: <strong>{ts.pct}%</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {!metrics && state === 'idle' && (
            <div className="box muted">
              Alege o variantă generată sau un clip inițial din proiect, apoi încarcă un screenshot din TikTok Studio (sau apasă „Folosește exemplul”).
            </div>
          )}
        </div>

        <div className="box" style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
          <div className="lbl">Diagnostic · AI</div>
          {state === 'reading' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="spin" /> Se analizează planul de montaj…
            </div>
          )}
          {!diag && state !== 'reading' && <div className="muted">Apare după ce sunt citite cifrele.</div>}
          {diag && (
            <>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {diag.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>

              <div className="lbl">Parametri consumați de variants.py</div>
              <div className="chips">
                <span className="chip lip">
                  primul shot → {api.SCALE_RO[diag.next.first_shot] || diag.next.first_shot}
                </span>
                <span className="chip">text ≤ {diag.next.max_words} cuvinte</span>
                <span className="chip">
                  ritm → {api.RHYTHM_RO[diag.next.beats_per_shot] || `${diag.next.beats_per_shot} beat-uri`}
                </span>
              </div>

              <button
                type="button"
                className="btn primary"
                style={{ marginTop: 'auto' }}
                disabled={state === 'rendering'}
                onClick={fix}
              >
                {state === 'rendering' ? (
                  <>
                    <span className="spin" /> &nbsp;Se randează…
                  </>
                ) : (
                  'Generează varianta corectată'
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {resolvedCorrected && (
        <div className="corrected-result fade-in">
          <div style={{ width: 170, flex: 'none' }}>
            <div className="frame out">
              {resolvedCorrected.video_url ? (
                <video
                  src={resolvedCorrected.video_url}
                  controls
                  playsInline
                  preload="auto"
                  className="frame-media"
                />
              ) : correctedFirstShot?.url ? (
                <video
                  src={correctedFirstShot.url}
                  muted
                  playsInline
                  preload="metadata"
                  className="frame-media"
                  onLoadedMetadata={(e) => {
                    if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.1;
                  }}
                />
              ) : (
                <div className="frame-placeholder" style={{ background: '#2a1d19' }}>
                  <span>{resolvedCorrected.name}</span>
                </div>
              )}
              {!resolvedCorrected.video_url && <div className="cap">{resolvedCorrected.text}</div>}
              <span className="chip lang-tag">{resolvedCorrected.lang}</span>
              {!resolvedCorrected.video_url && <div className="ai-tag">AI-assisted edit</div>}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="chip lip">Variantă nouă generată</span>
              <strong style={{ fontSize: 16 }}>{resolvedCorrected.name}</strong>
            </div>

            <div className="muted" style={{ fontSize: 13 }}>{resolvedCorrected.params}</div>
            {resolvedCorrected.text && (
              <div className="box" style={{ padding: '10px 12px', fontSize: 13 }}>
                <span className="lbl" style={{ display: 'block', marginBottom: 4 }}>Text overlay</span>
                „{resolvedCorrected.text}”
              </div>
            )}

            <div className="chips" style={{ marginTop: 'auto' }}>
              {onInspectVariant && (
                <button
                  type="button"
                  className="btn primary small"
                  onClick={() => onInspectVariant(resolvedCorrected)}
                >
                  Deschide în Generare & Comparație →
                </button>
              )}
              {resolvedCorrected.video_url && (
                <a
                  className="btn small"
                  href={resolvedCorrected.video_url}
                  download={`droploop_${resolvedCorrected.id}_${(resolvedCorrected.lang || 'ro').toLowerCase()}.mp4`}
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                >
                  Descarcă MP4
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, accent }) {
  return (
    <div className="stat">
      <div className="lbl">{label}</div>
      <div className="stat-v" style={accent ? { color: 'var(--accent-text)' } : undefined}>
        {value}
      </div>
    </div>
  );
}
