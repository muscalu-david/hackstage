export const STEPS = [
  { n: 1, label: 'Arhivă' },
  { n: 2, label: 'Analiză' },
  { n: 3, label: 'Variante' },
  { n: 4, label: 'Insights' },
];

export default function Header({
  activeStep,
  completed,
  title,
  mode,
  savedCount = 0,
  onSelectStep,
  onOpenArchive,
  onSample,
  busy,
}) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="logo">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="12" fill="none" stroke="var(--accent)" strokeWidth="2.5" />
            <path d="M10 9v10l8-5z" fill="var(--accent)" />
          </svg>
          DropLoop
          {mode && (
            <span
              className={`chip mode-pill ${mode === 'live' ? 'live' : 'mock'}`}
              title={
                mode === 'live'
                  ? 'Conectat la backend FastAPI (/api)'
                  : 'Backend oprit — rulează cu date locale de demonstrație'
              }
            >
              <i className="dot" />
              {mode === 'live' ? 'Live API' : 'Demo local'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span className="lbl">Proiect</span>
          <span className="project-title">{title || 'niciun proiect încă'}</span>
        </div>

        <nav className="steps" aria-label="Pași (navigare liberă)">
          {STEPS.map((s) => {
            const isNow = activeStep === s.n;
            const isDone = Boolean(completed?.[s.n]);
            const cls = isNow ? 'now' : isDone ? 'done' : '';
            return (
              <button
                key={s.label}
                type="button"
                className={`chip step ${cls}`}
                aria-current={isNow ? 'step' : undefined}
                onClick={() => onSelectStep(s.n)}
              >
                {isDone && !isNow ? '✓ ' : ''}
                {s.n} {s.label}
              </button>
            );
          })}
          <button
            type="button"
            className={`chip step ${activeStep === 'all' ? 'now' : ''}`}
            aria-current={activeStep === 'all' ? 'page' : undefined}
            onClick={() => onSelectStep('all')}
            title="Afișează toți pașii pe aceeași pagină"
          >
            Toate
          </button>
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn archive-btn"
            onClick={onOpenArchive}
            title="Deschide proiectele salvate"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M3 7h18M5 7v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7M9 11h6M2 4h20v3H2z" />
            </svg>
            Arhivă{savedCount > 0 ? ` (${savedCount})` : ''}
          </button>

          <button type="button" className="btn" onClick={onSample} disabled={busy}>
            Load sample project
          </button>
        </div>
      </div>
    </header>
  );
}
