import { useEffect, useState } from 'react';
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
  onRenameProject,
  onSaveCurrent,
  onNewProject,
  onDeleteProject,
}) {
  const [editingKey, setEditingKey] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');

  useEffect(() => {
    if (!open) {
      setEditingKey(null);
      return;
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (editingKey) setEditingKey(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, editingKey, onClose]);

  if (!open) return null;

  const commitRename = (p) => {
    const trimmed = draftTitle.trim();
    setEditingKey(null);
    if (trimmed && trimmed !== p.title) {
      onRenameProject?.(p, trimmed);
    }
  };

  return (
    <div className="modal-backdrop fade-in" role="dialog" aria-modal="true" aria-label="Arhivă proiecte" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="h2">Proiecte salvate</h2>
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
          Fiecare proiect complet — Arhivă (master + clipuri), Analiză (hook & waveform) și Variante — se salvează automat aici (pe server în <code>data/projects/</code> și local în browser).
        </p>

        {canSaveCurrent && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn small" onClick={onSaveCurrent} disabled={busy}>
              Salvează snapshot proiect curent
            </button>
          </div>
        )}

        {projects.length === 0 ? (
          <div className="box muted" style={{ textAlign: 'center', padding: '28px 16px' }}>
            Nu ai încă proiecte salvate. Încarcă masterul și clipurile tale (sau rulează un sample) și întregul proiect va fi păstrat aici.
          </div>
        ) : (
          <div className="archive-list">
            {projects.map((p) => {
              const isCurrent = p.archiveKey === activeKey;
              const isEditing = editingKey === p.archiveKey;

              return (
                <article key={p.archiveKey} className={`archive-item ${isCurrent ? 'active' : ''}`}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {isEditing ? (
                        <input
                          className="title-input"
                          value={draftTitle}
                          autoFocus
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onBlur={() => commitRename(p)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(p);
                            if (e.key === 'Escape') setEditingKey(null);
                          }}
                          aria-label="Redenumește proiectul"
                        />
                      ) : (
                        <>
                          <span className="clip-name" style={{ fontSize: 15 }} title={p.title}>
                            {p.title}
                          </span>
                          <button
                            type="button"
                            className="tiny-edit-btn"
                            onClick={() => {
                              setEditingKey(p.archiveKey);
                              setDraftTitle(p.title);
                            }}
                            title="Redenumește proiectul"
                            aria-label={`Redenumește ${p.title}`}
                          >
                            ✎
                          </button>
                        </>
                      )}

                      {isCurrent && <span className="chip lip">Activ</span>}
                      <span className={`chip ${p.source === 'server' ? 'broll' : 'subtle'}`}>
                        {p.source === 'server' ? 'Server' : 'Local'}
                      </span>
                      {p.isSample && <span className="chip subtle">Sample</span>}
                    </div>

                    <div className="chips" style={{ marginTop: 8, gap: 6 }}>
                      <span className="chip subtle">
                        Arhivă: {p.clipCount} {p.clipCount === 1 ? 'clip' : 'clipuri'}
                      </span>
                      <span className={`chip ${p.hasAnalysis ? 'on' : 'subtle'}`}>
                        {p.hasAnalysis
                          ? `Analiză ✓${p.bpm ? ` · ${p.bpm} BPM` : ''}${p.duration ? ` · ${fmt(p.duration)}` : ''}`
                          : 'Neanalizat'}
                      </span>
                      <span className={`chip ${p.variantCount > 0 ? 'broll' : 'subtle'}`}>
                        Variante: {p.variantCount}
                      </span>
                    </div>

                    {p.savedAt > 0 && (
                      <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
                        Salvat: {fmtDate(p.savedAt)}
                        {p.masterName ? ` · ${p.masterName}` : ''}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
                    <button
                      type="button"
                      className={`btn small ${isCurrent ? '' : 'primary'}`}
                      disabled={busy || isCurrent}
                      onClick={() => onOpenProject(p)}
                    >
                      {isCurrent ? 'Deschis' : 'Deschide'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy}
                      onClick={() => onDeleteProject(p)}
                      aria-label={`Șterge ${p.title}`}
                      title="Șterge proiectul"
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
