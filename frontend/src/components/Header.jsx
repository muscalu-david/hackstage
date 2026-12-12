import { useEffect, useState } from 'react';

export const STEPS = [
  { n: 1, label: 'Analiză' },
  { n: 2, label: 'Generare' },
  { n: 3, label: 'Insights' },
];

export default function Header({
  activeStep,
  completed,
  title,
  mode,
  savedCount = 0,
  hasContent = false,
  hasUnsaved = false,
  saving = false,
  onSelectStep,
  onRenameTitle,
  onCreateProject,
  onSaveDraft,
  onDiscardDraft,
  onOpenArchive,
  busy,
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title || '');

  useEffect(() => {
    if (!editing) setDraft(title || '');
  }, [title, editing]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== title) {
      onRenameTitle?.(trimmed);
    }
  };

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="lbl">Proiect</span>
            {hasContent && (
              <span className={hasUnsaved ? 'unsaved-dot' : 'saved-dot'}>
                {hasUnsaved ? 'Nesalvat ●' : 'Salvat ✓'}
              </span>
            )}
          </div>
          {editing ? (
            <input
              className="title-input"
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') {
                  setDraft(title || '');
                  setEditing(false);
                }
              }}
              aria-label="Nume proiect"
            />
          ) : (
            <button
              type="button"
              className="project-title-btn"
              onClick={() => title && setEditing(true)}
              disabled={!title}
              title={title ? 'Click pentru a redenumi proiectul' : undefined}
            >
              <span className="project-title">{title || 'niciun proiect încă'}</span>
              {title && <span className="edit-hint">✎</span>}
            </button>
          )}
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
            className={`btn small ${!hasContent ? 'primary' : ''}`}
            onClick={onCreateProject}
            disabled={busy}
            title="Încarcă master audio și clipuri video"
          >
            + Creează proiect
          </button>

          {hasContent && (
            <>
              <button
                type="button"
                className={`btn small ${hasUnsaved ? 'primary' : ''}`}
                onClick={onSaveDraft}
                disabled={busy || saving}
                title="Salvează întregul proiect (audio + videoclipuri + analiză + variante) în Proiectele mele"
              >
                {saving ? 'Se salvează…' : hasUnsaved ? 'Salvează draft' : 'Salvat ✓'}
              </button>
              <button
                type="button"
                className="btn small danger"
                onClick={onDiscardDraft}
                disabled={busy || saving}
                title="Renunță la draft-ul curent fără a-l salva"
              >
                Renunță fără salvare
              </button>
            </>
          )}

          <button
            type="button"
            className="btn small archive-btn"
            onClick={onOpenArchive}
            title="Deschide lista de proiecte salvate"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M3 7h18M5 7v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7M9 11h6M2 4h20v3H2z" />
            </svg>
            Proiectele mele{savedCount > 0 ? ` (${savedCount})` : ''}
          </button>
        </div>
      </div>
    </header>
  );
}
