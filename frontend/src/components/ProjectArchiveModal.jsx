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
  hasContent,
  hasUnsaved,
  saving,
  busy,
  onClose,
  onOpenProject,
  onRenameProject,
  onSaveDraft,
  onDiscardDraft,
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
    <div className="modal-backdrop fade-in" role="dialog" aria-modal="true" aria-label="Proiectele mele" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="h2">Proiectele mele</h2>
            <span className="chip">{projects.length}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn primary small" onClick={onNewProject} disabled={busy || saving}>
              + Proiect nou
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Închide">
              ×
            </button>
          </div>
        </div>

        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Fiecare proiect păstrează toate videoclipurile, audio-ul master, analiza și variantele. Apasă <strong>Deschide</strong> ca să le tragi automat în arhiva actuală.
        </p>

        {hasContent && hasUnsaved && (
          <div className="unsaved-banner">
            <div style={{ fontSize: 13 }}>
              <strong>Draft nesalvat</strong> în spațiul curent. Vrei să-l salvezi înainte să schimbi proiectul?
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn primary small" onClick={onSaveDraft} disabled={busy || saving}>
                {saving ? 'Se salvează…' : 'Salvează draft'}
              </button>
              <button type="button" className="btn small danger" onClick={onDiscardDraft} disabled={busy || saving}>
                Renunță fără salvare
              </button>
            </div>
          </div>
        )}

        {projects.length === 0 ? (
          <div className="box muted" style={{ textAlign: 'center', padding: '28px 16px' }}>
            Nu ai încă proiecte salvate. Încarcă videoclipurile + audio-ul și apasă <strong>Salvează draft</strong> ca să păstrezi proiectul aici.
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
                        {p.clipCount} {p.clipCount === 1 ? 'video' : 'videoclipuri'}
                        {p.masterName ? ' · 1 audio' : ''}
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
                      disabled={busy || saving}
                      onClick={() => onOpenProject(p)}
                      title="Încarcă toate videoclipurile, audio-ul, analiza și variantele în arhiva actuală"
                    >
                      {isCurrent ? 'Reîncarcă' : 'Deschide'}
                    </button>
                    <button
                      type="button"
                      className="btn small danger"
                      disabled={busy || saving}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(p);
                      }}
                      aria-label={`Șterge ${p.title}`}
                      title="Șterge proiectul definitiv"
                    >
                      Șterge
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
