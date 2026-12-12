import { useState } from 'react';

const ALL_LANGS = ['RO', 'EN', 'ES', 'TR'];

export default function GeneratePanel({ busy, onGenerate }) {
  const [count, setCount] = useState(5);
  const [langs, setLangs] = useState(['RO', 'EN', 'ES']);

  const toggle = (l) =>
    setLangs((cur) => (cur.includes(l) ? (cur.length > 1 ? cur.filter((x) => x !== l) : cur) : [...cur, l]));

  return (
    <section className="panel" style={{ flex: '1 1 420px' }}>
      <h2 className="h2">Generează variante</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="nvar" className="lbl">Număr de variante: {count}</label>
        <input id="nvar" type="range" min="1" max="10" value={count} onChange={(e) => setCount(+e.target.value)} />
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>Limbi pentru text</div>
        <div className="chips">
          {ALL_LANGS.map((l) => (
            <button key={l} className={`chip ${langs.includes(l) ? 'on' : ''}`} onClick={() => toggle(l)} aria-pressed={langs.includes(l)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>Ce variază</div>
        <div className="chips">
          <span className="chip">Hook #1–#3</span>
          <span className="chip">Primul shot</span>
          <span className="chip">Ritm tăieturi</span>
          <span className="chip">Stil text</span>
        </div>
      </div>
      <div className="muted">Variante creative diferite, pentru A/B testing. Niciun deepfake: doar footage real + text.</div>
      <button className="btn primary" style={{ marginTop: 'auto' }} disabled={busy} onClick={() => onGenerate({ count, langs })}>
        {busy ? <><span className="spin" /> &nbsp;Se randează…</> : `Generează ${count} variante`}
      </button>
    </section>
  );
}
