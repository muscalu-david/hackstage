import { useEffect } from 'react';
import UploadZone from './UploadZone.jsx';

export default function CreateProjectModal({
  open,
  title,
  onTitleChange,
  uploadProps,
  hasAnalysis,
  onClose,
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
    <div
      className="modal-backdrop modal-center fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Creează proiect"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div>
            <h2 className="h2">Creează proiect</h2>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              Încarcă masterul audio și clipurile brute din concert sau backstage.
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Închide">
            ×
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="new-proj-title" className="lbl">
            Nume proiect (opțional)
          </label>
          <input
            id="new-proj-title"
            className="text-input"
            type="text"
            placeholder="ex: Live Arena 2026"
            value={title}
            onChange={(e) => onTitleChange?.(e.target.value)}
          />
        </div>

        <UploadZone {...uploadProps} embedded />

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn small" onClick={onClose}>
            {hasAnalysis ? 'Vezi Analiza' : 'Închide'}
          </button>
        </div>
      </div>
    </div>
  );
}
