const STEPS = ['Arhivă', 'Analiză', 'Variante', 'Insights'];

export default function Header({ stage, title, onSample, busy }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="logo">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="12" fill="none" stroke="var(--accent)" strokeWidth="2.5" />
            <path d="M10 9v10l8-5z" fill="var(--accent)" />
          </svg>
          DropLoop
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span className="lbl">Proiect</span>
          <span style={{ fontWeight: 600 }}>{title || 'niciun proiect încă'}</span>
        </div>
        <nav className="steps" aria-label="Pași">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const cls = n < stage ? 'done' : n === stage ? 'now' : '';
            return (
              <span key={s} className={`chip step ${cls}`}>
                {n < stage ? '✓ ' : ''}{n} {s}
              </span>
            );
          })}
        </nav>
        <button className="btn" onClick={onSample} disabled={busy}>Load sample project</button>
      </div>
    </header>
  );
}
