import { useEffect } from 'react';
import { fmt } from '../api/client.js';

function fmtDate(ts) {
  if (!ts) return '';
  try {
    return new Intl.DateTimeFormat('ro-RO', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export default function ProjectArchiveModal({
  open,
  projects,
  activeKey,
  canSaveCurrent,
  busy,
  onClose,
  onOpenProject,
  onSaveCurrent,
  onNewProject,
  onDeleteProject,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop fade-in" role="dialog" aria-modal="true" aria-label="Arhivă proiecte" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="h2">Arhivă proiecte</h2>
            <span className="chip">{projects.length}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn primary small" onClick={onNewProject} disabled={busy}>
              + Proiect nou
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Închide">
              ×
            </button>
          </div>
        </div>

        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Proiectele tale (fișiere, analiză, variante) se salvează automat aici ca să poți reveni oricând la ele.
        </p>

        {canSaveCurrent && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn small" onClick={onSaveCurrent} disabled={busy}>
              Salvează proiectul curent în arhivă
            </button>
          </div>
        )}

        {projects.length === 0 ? (
          <div className="box muted" style={{ textAlign: 'center', padding: '28px 16px' }}>
            Nu ai încă proiecte vechi salvate. Încarcă un proiect sau apasă „Load sample project” și va apărea automat aici.
          </div>
        ) : (
          <div className="archive-list">
            {projects.map((p) => {
              const isCurrent = p.archiveKey === activeKey;
              return (
                <article key={p.archiveKey} className={`archive-item ${isCurrent ? 'active' : ''}`}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="clip-name" style={{ fontSize: 15 }} title={p.title}>
                        {p.title}
                      </span>
                      {isCurrent && <span className="chip lip">Activ</span>}
                      <span className="chip subtle">{p.apiMode === 'live' ? 'Live' : 'Local'}</span>
                    </div>

                    <div className="chips" style={{ marginTop: 6, gap: 6 }}>
                      <span className="chip subtle">
                        {p.clipCount} {p.clipCount === 1 ? 'clip' : 'clipuri'}
                      </span>
                      {p.variantCount > 0 && (
                        <span className="chip subtle">
                          {p.variantCount} {p.variantCount === 1 ? 'variantă' : 'variante'}
                        </span>
                      )}
                      {p.bpm && (
                        <span className="chip subtle">
                          {p.bpm} BPM{p.duration ? ` · ${fmt(p.duration)}` : ''}
                        </span>
                      )}
                      {p.savedAt && <span className="muted" style={{ fontSize: 11, alignSelf: 'center' }}>{fmtDate(p.savedAt)}</span>}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
                    <button
                      type="button"
                      className={`btn small ${isCurrent ? '' : 'primary'}`}
                      disabled={busy || isCurrent}
                      onClick={() => onOpenProject(p.archiveKey)}
                    >
                      {isCurrent ? 'Deschis' : 'Deschide'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy}
                      onClick={() => onDeleteProject(p.archiveKey)}
                      aria-label={`Șterge ${p.title}`}
                      title="Șterge din arhivă"
                    >
                      ×
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
