import { useRef, useState } from 'react';
import { KIND_RO } from '../api/client.js';

export default function UploadZone({ project, progress, onFiles, onSample }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);

  const take = (list) => {
    const files = Array.from(list || []);
    if (files.length) onFiles(files);
  };

  const clips = project?.clips || [];
  return (
    <section className="panel" style={{ flex: '1 1 360px' }}>
      <div className="panel-head">
        <h2 className="h2">Arhivă</h2>
        {project && <span className="chip">{clips.length} clipuri · 1 master</span>}
      </div>

      <div
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9BA1AB" strokeWidth="2" aria-hidden="true">
          <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
        </svg>
        <div style={{ flex: 1 }} className="muted">Trage aici masterul și clipurile</div>
        <button className="btn" onClick={() => input.current.click()} disabled={!!progress}>Alege</button>
        <input ref={input} type="file" multiple accept="video/*,audio/*" hidden onChange={(e) => take(e.target.files)} />
      </div>

      {!project && <button className="btn" onClick={onSample}>sau încarcă proiectul demo</button>}

      {project && (
        <div className="box" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div className="lbl">Master de studio</div>
            <div style={{ fontWeight: 600, marginTop: 2 }}>{project.master.name}</div>
          </div>
          <div style={{ textAlign: 'right', color: 'var(--text-2)' }}>
            {project.analysis ? `3:20 · ${project.analysis.bpm} BPM` : '…'}
          </div>
        </div>
      )}

      {progress && (
        <div className="fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span><span className="spin" /> &nbsp;Ingest + aliniere</span>
            <span className="muted">{progress.done}/{progress.total}</span>
          </div>
          <div className="progress"><div style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
        </div>
      )}

      {clips.length > 0 && (
        <>
          <div className="lbl" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Clip</span><span>Aliniere</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 460, overflowY: 'auto' }}>
            {clips.map((c) => (
              <div key={c.id} className="clip fade-in" style={{ opacity: c.status === 'pending' ? 0.45 : 1 }}>
                <div className="clip-thumb">{c.url && <video src={c.url} muted preload="metadata" />}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="clip-name">{c.name}</div>
                  <div className="chips" style={{ marginTop: 4, gap: 6 }}>
                    {c.status === 'pending' ? (
                      <span className="chip">în așteptare</span>
                    ) : (
                      <>
                        <span className="chip">{KIND_RO[c.kind]}</span>
                        <span className={`chip ${c.lip ? 'lip' : 'broll'}`}>{c.lip ? 'Lip-sync' : 'B-roll'}</span>
                      </>
                    )}
                  </div>
                </div>
                <div style={{ width: 76, textAlign: 'right' }}>
                  <div style={{ fontWeight: 600 }}>{c.conf == null ? '—' : c.conf.toFixed(2)}</div>
                  <div className="meter">
                    <div style={{ width: `${Math.round((c.conf || 0) * 100)}%`, background: c.lip ? 'var(--accent)' : 'var(--broll)' }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
