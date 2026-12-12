export default function VariantGrid({ variants, selected, onSelect }) {
  return (
    <section className="panel fade-in">
      <div className="panel-head">
        <h2 className="h2">Variante</h2>
        <span className="muted">Click pe o variantă ca s-o vezi în „Înainte / după”</span>
      </div>
      <div className="grid-variants">
        {variants.map((v) => {
          const first = v.shots[0];
          const on = selected?.id === v.id;
          return (
            <article key={v.id} className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                className={`frame ${on ? 'out' : ''}`}
                style={{ padding: 0, cursor: 'pointer', background: first?.lip ? '#2a1d19' : '#18202c', outline: on ? '2px solid var(--accent)' : 'none' }}
                onClick={() => onSelect(v)}
                aria-label={`Previzualizează ${v.name}`}
              >
                {first?.url && <video src={first.url} muted preload="metadata" />}
                <div className="cap">{v.text}</div>
                <span className="chip lang-tag">{v.lang}</span>
                <div className="ai-tag">AI-assisted edit</div>
              </button>
              <div style={{ fontWeight: 600 }}>
                {v.name} {v.corrected && <span className="chip lip" style={{ marginLeft: 4 }}>nou</span>}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>{v.params}</div>
              <button className="btn small" onClick={() => alert('În prototip nu există fișier real de descărcat.')}>Descarcă</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
