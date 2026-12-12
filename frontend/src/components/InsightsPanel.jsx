import { useRef, useState } from 'react';
import * as api from '../api/client.js';

export default function InsightsPanel({ project, variants, onCorrected }) {
  const [variantId, setVariantId] = useState(variants[1]?.id || variants[0].id);
  const [shot, setShot] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [diag, setDiag] = useState(null);
  const [state, setState] = useState('idle'); // idle | reading | diagnosing | done | rendering
  const input = useRef(null);
  const variant = variants.find((v) => v.id === variantId) || variants[0];

  async function run(file) {
    if (shot?.url) URL.revokeObjectURL(shot.url);
    setShot(file ? { name: file.name, url: URL.createObjectURL(file) } : { name: 'screenshot de exemplu', url: null });
    setDiag(null);
    setState('reading');
    const m = await api.readScreenshot(file);
    setMetrics(m);
    setState('diagnosing');
    setDiag(await api.diagnose(m, variant));
    setState('done');
  }

  async function fix() {
    setState('rendering');
    const v = await api.correctedVariant(project, variant, diag.next, variants.length + 1);
    onCorrected(v);
    setState('done');
  }

  function reset() {
    if (shot?.url) URL.revokeObjectURL(shot.url);
    setShot(null);
    setMetrics(null);
    setDiag(null);
    setState('idle');
  }

  const pts = metrics?.retention.map(([s, p]) => `${(s / 16) * 400},${110 - p}`).join(' ');

  return (
    <section className="panel fade-in">
      <div className="panel-head">
        <h2 className="h2">Insights din TikTok Studio</h2>
        <span className="chip">Date de exemplu</span>
      </div>
      <div className="row">
        <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="lbl" htmlFor="vsel">Pentru varianta</label>
          <select
            id="vsel"
            value={variantId}
            onChange={(e) => { setVariantId(e.target.value); reset(); }}
            style={{ background: 'var(--well)', color: 'var(--text)', border: '1px solid var(--line-2)', borderRadius: 10, minHeight: 44, padding: '0 10px' }}
          >
            {variants.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.lang}</option>)}
          </select>
          <div
            className="drop"
            style={{ flexDirection: 'column', justifyContent: 'center', aspectRatio: '3 / 4', maxHeight: 320, textAlign: 'center', overflow: 'hidden', position: 'relative' }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) run(f); }}
          >
            {shot ? (
              shot.url
                ? <img src={shot.url} alt="Screenshot încărcat" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
                : <div className="muted">{shot.name}</div>
            ) : (
              <>
                <div className="muted">Trage screenshot-ul din TikTok Studio</div>
                <button className="btn" onClick={() => input.current.click()}>Alege imagine</button>
                <button className="btn small" onClick={() => run(null)}>Folosește exemplul</button>
              </>
            )}
            <input ref={input} type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && run(e.target.files[0])} />
          </div>
          {shot && <button className="btn small" onClick={reset}>Alt screenshot</button>}
        </div>

        <div style={{ flex: '2 1 380px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {state === 'reading' && <div className="box"><span className="spin" /> &nbsp;Claude citește screenshot-ul…</div>}
          {metrics && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
                <Stat label="Vizualizări" value="[N]" />
                <Stat label="Timp mediu" value={`${String(metrics.avgWatch).replace('.', ',')} s`} />
                <Stat label="Vizionat complet" value={`${metrics.completion}%`} />
                <Stat label="Pleacă la 2 s" value={`${metrics.dropAt2s}%`} />
              </div>
              <div className="box">
                <div className="lbl" style={{ marginBottom: 8 }}>Retenție (citită din screenshot)</div>
                <svg viewBox="0 0 400 120" style={{ width: '100%', height: 120 }} role="img" aria-label="Curba de retenție">
                  <line x1="0" y1="110" x2="400" y2="110" stroke="#33373f" />
                  <line x1="50" y1="0" x2="50" y2="110" stroke="var(--accent)" strokeDasharray="4 4" />
                  <polyline points={pts} fill="none" stroke="var(--broll)" strokeWidth="3" />
                  <text x="58" y="16" fill="var(--accent-text)" fontSize="12">2 s: −{metrics.dropAt2s}%</text>
                </svg>
              </div>
            </>
          )}
          {!metrics && state === 'idle' && (
            <div className="box muted">Încarcă un screenshot ca să vezi cifrele extrase și curba de retenție.</div>
          )}
        </div>

        <div className="box" style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
          <div className="lbl">Diagnostic · Claude</div>
          {state === 'diagnosing' && <div><span className="spin" /> &nbsp;Se analizează varianta…</div>}
          {!diag && state !== 'diagnosing' && <div className="muted">Apare după ce sunt citite cifrele.</div>}
          {diag && (
            <>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {diag.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
              <div className="lbl">Parametri pentru varianta următoare</div>
              <div className="chips">
                <span className="chip">primul shot → prim-plan</span>
                <span className="chip">text ≤ {diag.next.maxWords} cuvinte</span>
                <span className="chip">ritm neschimbat</span>
              </div>
              <button className="btn primary" style={{ marginTop: 'auto' }} disabled={state === 'rendering'} onClick={fix}>
                {state === 'rendering' ? <><span className="spin" /> &nbsp;Se randează…</> : 'Generează varianta corectată'}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <div className="lbl">{label}</div>
      <div className="stat-v">{value}</div>
    </div>
  );
}
