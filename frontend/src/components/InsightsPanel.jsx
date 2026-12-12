import { useEffect, useRef, useState } from 'react';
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

export default function InsightsPanel({ project, variants, mode, onCorrected, onInsightsDone }) {
  const list = variants.length > 0 ? variants : [FALLBACK_VARIANT];
  const [variantId, setVariantId] = useState(list[1]?.id || list[0].id);
  const [shot, setShot] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [diag, setDiag] = useState(null);
  const [error, setError] = useState(null);
  const [state, setState] = useState('idle'); // idle | reading | done | rendering
  const input = useRef(null);

  // Keep selected variantId valid when variants list changes
  useEffect(() => {
    if (!list.some((v) => v.id === variantId)) {
      setVariantId(list[1]?.id || list[0].id);
    }
  }, [variants, variantId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Revoke object URL on unmount
  useEffect(() => {
    return () => {
      if (shot?.url) URL.revokeObjectURL(shot.url);
    };
  }, [shot]);

  const variant = list.find((v) => v.id === variantId) || list[0];

  async function run(file) {
    if (!variant) return;
    if (shot?.url) URL.revokeObjectURL(shot.url);
    setShot(
      file
        ? { name: file.name, url: URL.createObjectURL(file) }
        : { name: 'tiktok_studio_sample.png', url: null }
    );
    setMetrics(null);
    setDiag(null);
    setError(null);
    setState('reading');

    try {
      const res = await api.runInsights(project, variant, file);
      setMetrics(res.metrics);
      setDiag(res.diagnosis);
      setState('done');
      onInsightsDone?.();
    } catch (err) {
      setError(err.message || 'Nu s-a putut analiza screenshot-ul.');
      setState('idle');
    }
  }

  async function fix() {
    if (!variant || !diag) return;
    setError(null);
    setState('rendering');
    try {
      const v = await api.generateCorrectedVariant(project, variant, diag.next, variants.length + 1);
      onCorrected(v);
      setState('done');
    } catch (err) {
      setError(err.message || 'Nu s-a putut genera varianta corectată.');
      setState('done');
    }
  }

  function reset() {
    if (shot?.url) URL.revokeObjectURL(shot.url);
    setShot(null);
    setMetrics(null);
    setDiag(null);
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

  return (
    <section id="section-insights" className="panel fade-in">
      <div className="panel-head">
        <h2 className="h2">Insights din TikTok Studio</h2>
        <span className="chip">{mode === 'live' ? 'Claude Vision · Live' : 'Demo local'}</span>
      </div>

      {error && <div className="alert-err">{error}</div>}

      <div className="row">
        <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="lbl" htmlFor="vsel">
            Pentru varianta
          </label>
          <select
            id="vsel"
            value={variantId}
            onChange={(e) => {
              setVariantId(e.target.value);
              reset();
            }}
            className="select"
          >
            {list.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} · {v.lang}
              </option>
            ))}
          </select>

          <div
            className="drop"
            style={{
              flexDirection: 'column',
              justifyContent: 'center',
              aspectRatio: '3 / 4',
              maxHeight: 320,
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
            {shot ? (
              shot.url ? (
                <img
                  src={shot.url}
                  alt="Screenshot încărcat"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              ) : (
                <div style={{ padding: 12 }}>
                  <div className="chip" style={{ marginBottom: 8 }}>
                    Screenshot demo
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {shot.name}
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

          {shot && (
            <button type="button" className="btn small" onClick={reset}>
              Alt screenshot
            </button>
          )}
        </div>

        <div style={{ flex: '2 1 380px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {state === 'reading' && (
            <div className="box" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="spin" />
              Claude citește screenshot-ul și diagnostichează varianta…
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
              Încarcă un screenshot din TikTok Studio (sau apasă „Folosește exemplul”) ca să extragem cifrele și curba de retenție.
            </div>
          )}
        </div>

        <div className="box" style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
          <div className="lbl">Diagnostic · Claude</div>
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
