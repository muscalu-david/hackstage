import { useRef, useState } from 'react';
import { KIND_RO, SCALE_RO, fmt } from '../api/client.js';

export default function UploadZone({ project, progress, onFiles, onSample }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);

  const take = (list) => {
    const files = Array.from(list || []);
    if (files.length) onFiles(files);
    if (input.current) input.current.value = '';
  };

  const clips = project?.clips || [];
  const syncedCount = clips.filter((c) => c.lip).length;
  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <section id="section-archive" className="panel" style={{ flex: '1 1 360px' }}>
      <div className="panel-head">
        <h2 className="h2">Arhivă</h2>
        {project && (
          <span className="chip">
            {clips.length} clipuri · {syncedCount > 0 ? `${syncedCount} lip-sync` : '1 master'}
          </span>
        )}
      </div>

      <div
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!progress) take(e.dataTransfer.files);
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9BA1AB" strokeWidth="2" aria-hidden="true">
          <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
        </svg>
        <div style={{ flex: 1 }} className="muted">
          Trage aici masterul audio și clipurile brute
        </div>
        <button type="button" className="btn" onClick={() => input.current.click()} disabled={!!progress}>
          Alege
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept="video/*,audio/*,.mov,.mp4,.m4v,.webm,.wav,.mp3,.mpeg,.flac,.m4a,.aac,.ogg,.opus,.aiff"
          hidden
          onChange={(e) => take(e.target.files)}
        />
      </div>

      {!project && (
        <button type="button" className="btn" onClick={onSample}>
          sau încarcă proiectul demo
        </button>
      )}

      {project && (
        <div className="box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="lbl">Master de studio</div>
            <div className="clip-name" style={{ marginTop: 2 }} title={project.master.name}>
              {project.master.name}
            </div>
          </div>
          <div style={{ textAlign: 'right', color: 'var(--text-2)', whiteSpace: 'nowrap', fontWeight: 500 }}>
            {project.analysis
              ? `${fmt(project.analysis.duration)} · ${project.analysis.bpm} BPM`
              : progress
                ? 'se analizează…'
                : 'gata'}
          </div>
        </div>
      )}

      {progress && (
        <div className="fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span className="spin" />
              {progress.stage || 'Ingest + aliniere'}
            </span>
            <span className="muted">
              {progress.total > 0 ? `${progress.done}/${progress.total}` : '…'}
            </span>
          </div>
          <div className="progress">
            <div style={{ width: `${pct || 12}%` }} />
          </div>
        </div>
      )}

      {clips.length > 0 && (
        <>
          <div className="lbl" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Clip ({clips.length})</span>
            <span>Aliniere</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 460, overflowY: 'auto', paddingRight: 2 }}>
            {clips.map((c) => {
              const isFailed = c.status === 'failed';
              const isPending = c.status === 'pending' || c.status === 'processing';
              return (
                <div
                  key={c.id}
                  className={`clip fade-in ${isFailed ? 'clip-failed' : ''}`}
                  style={{ opacity: isPending ? 0.5 : 1 }}
                  title={c.description || c.error || c.name}
                >
                  <div className="clip-thumb">
                    {c.thumbnail_url ? (
                      <img src={c.thumbnail_url} alt="" />
                    ) : c.url ? (
                      <video src={c.url} muted preload="metadata" />
                    ) : (
                      <span className="thumb-fallback">{c.kind === 'crowd' ? 'CR' : c.kind === 'backstage' ? 'BS' : 'LV'}</span>
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="clip-name">{c.name}</div>
                    <div className="chips" style={{ marginTop: 4, gap: 6 }}>
                      {isPending ? (
                        <span className="chip">în așteptare</span>
                      ) : isFailed ? (
                        <span className="chip err" title={c.error || 'Eroare la procesare'}>
                          eșuat
                        </span>
                      ) : (
                        <>
                          <span className="chip">{KIND_RO[c.kind] || c.kind}</span>
                          <span className={`chip ${c.lip ? 'lip' : 'broll'}`}>{c.lip ? 'Lip-sync' : 'B-roll'}</span>
                          {c.shot_scale && <span className="chip subtle">{SCALE_RO[c.shot_scale] || c.shot_scale}</span>}
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ width: 76, textAlign: 'right', flex: 'none' }}>
                    <div style={{ fontWeight: 600 }}>
                      {isFailed ? 'ERR' : c.conf == null ? '—' : c.conf.toFixed(2)}
                    </div>
                    <div className="meter">
                      <div
                        style={{
                          width: `${Math.round((c.conf || 0) * 100)}%`,
                          background: isFailed ? '#ef4444' : c.lip ? 'var(--accent)' : 'var(--broll)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
