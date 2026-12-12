import { useEffect, useMemo, useRef, useState } from 'react';
import { KIND_RO, SCALE_RO, fmt } from '../api/client.js';

function fmtSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function UploadZone({
  project,
  stagedMaster,
  stagedClips = [],
  hasDirtyStaged = false,
  hasUnsaved = false,
  saving = false,
  progress,
  onFiles,
  onAnalyzeStaged,
  onRemoveStagedClip,
  onSaveDraft,
  onDiscardDraft,
  onSample,
}) {
  const [over, setOver] = useState(false);
  const input = useRef(null);

  // Create stable preview URLs for staged local video files not yet in `project.clips`
  const stagedPreviewUrls = useMemo(() => {
    const map = new Map();
    for (const f of stagedClips) {
      map.set(`${f.name}:${f.size}`, URL.createObjectURL(f));
    }
    return map;
  }, [stagedClips]);

  useEffect(() => {
    return () => {
      for (const u of stagedPreviewUrls.values()) URL.revokeObjectURL(u);
    };
  }, [stagedPreviewUrls]);

  const take = (list) => {
    const files = Array.from(list || []);
    if (files.length) onFiles(files);
    if (input.current) input.current.value = '';
  };

  const projectClips = project?.clips || [];
  const projectClipNames = new Set(projectClips.map((c) => c.name));
  // Show any staged clips that aren't already represented in `project.clips`
  const extraStaged = stagedClips.filter((f) => !projectClipNames.has(f.name));

  const totalClipsCount = projectClips.length + extraStaged.length;
  const syncedCount = projectClips.filter((c) => c.lip).length;
  const masterName = stagedMaster?.name || project?.master?.name || null;
  const hasAnyArchive = Boolean(project || stagedMaster || stagedClips.length > 0);
  const canAnalyzeStaged = Boolean(stagedMaster && stagedClips.length > 0);
  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <section id="section-archive" className="panel" style={{ flex: '1 1 360px' }}>
      <div className="panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 className="h2">Arhivă</h2>
          {hasAnyArchive && (
            <span className="chip">
              {totalClipsCount} {totalClipsCount === 1 ? 'clip' : 'clipuri'}
              {syncedCount > 0 ? ` · ${syncedCount} lip-sync` : masterName ? ' · 1 master' : ''}
            </span>
          )}
        </div>
        {hasAnyArchive && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {onSaveDraft && (
              <button
                type="button"
                className={`btn small ${hasUnsaved ? 'primary' : ''}`}
                onClick={onSaveDraft}
                disabled={!!progress || saving}
                title="Salvează toate videoclipurile și audio-ul ca proiect în Arhivă"
              >
                {saving ? 'Se salvează…' : hasUnsaved ? 'Salvează draft' : 'Salvat ✓'}
              </button>
            )}
            {onDiscardDraft && (
              <button
                type="button"
                className="btn small danger"
                onClick={onDiscardDraft}
                disabled={!!progress || saving}
                title="Renunță fără a salva proiectul curent"
              >
                Renunță fără salvare
              </button>
            )}
          </div>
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
          {hasAnyArchive
            ? 'Adaugă mai multe clipuri sau schimbă masterul (se păstrează în cache)'
            : 'Trage aici masterul audio și clipurile brute (chiar și pe rând)'}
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

      {!hasAnyArchive && (
        <button type="button" className="btn" onClick={onSample}>
          sau încarcă proiectul demo
        </button>
      )}

      {masterName && (
        <div className="box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="lbl">Master de studio</div>
            <div className="clip-name" style={{ marginTop: 2 }} title={masterName}>
              {masterName}
            </div>
          </div>
          <div style={{ textAlign: 'right', color: 'var(--text-2)', whiteSpace: 'nowrap', fontWeight: 500 }}>
            {project?.analysis && !hasDirtyStaged
              ? `${fmt(project.analysis.duration)} · ${project.analysis.bpm} BPM`
              : progress
                ? 'se analizează…'
                : stagedMaster
                  ? fmtSize(stagedMaster.size) || 'în cache'
                  : 'gata'}
          </div>
        </div>
      )}

      {!progress && !masterName && stagedClips.length > 0 && (
        <div className="cache-hint fade-in">
          <strong>{stagedClips.length}</strong> {stagedClips.length === 1 ? 'clip păstrat' : 'clipuri păstrate'} în cache. Adaugă și fișierul <strong>audio master</strong> (.mp3 / .wav) pentru a porni analiza.
        </div>
      )}

      {!progress && masterName && totalClipsCount === 0 && (
        <div className="cache-hint fade-in">
          Master audio păstrat în cache. Adaugă cel puțin un <strong>clip video</strong> pentru a porni analiza.
        </div>
      )}

      {!progress && canAnalyzeStaged && (hasDirtyStaged || !project?.analysis) && onAnalyzeStaged && (
        <button type="button" className="btn primary" onClick={onAnalyzeStaged}>
          {project?.analysis
            ? `Re-analizează cu toate cele ${stagedClips.length} clipuri`
            : `Analizează arhiva (${stagedClips.length} ${stagedClips.length === 1 ? 'clip' : 'clipuri'})`}
        </button>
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

      {totalClipsCount > 0 && (
        <>
          <div className="lbl" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Clipuri ({totalClipsCount})</span>
            <span>Aliniere / Cache</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 460, overflowY: 'auto', paddingRight: 2 }}>
            {extraStaged.map((f) => {
              const key = `${f.name}:${f.size}`;
              const previewUrl = stagedPreviewUrls.get(key);
              return (
                <div key={`staged-${key}`} className="clip fade-in" title={f.name}>
                  <div className="clip-thumb">
                    {previewUrl ? (
                      <video src={previewUrl} muted preload="metadata" />
                    ) : (
                      <span className="thumb-fallback">VID</span>
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="clip-name">{f.name}</div>
                    <div className="chips" style={{ marginTop: 4, gap: 6 }}>
                      <span className="chip broll">În cache</span>
                      {f.size > 0 && <span className="chip subtle">{fmtSize(f.size)}</span>}
                    </div>
                  </div>
                  {onRemoveStagedClip && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onRemoveStagedClip(f)}
                      aria-label={`Elimină ${f.name}`}
                      title="Elimină din arhivă"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}

            {projectClips.map((c) => {
              const isFailed = c.status === 'failed';
              const isPending = c.status === 'pending' || c.status === 'processing';
              const stagedMatch = stagedClips.find((f) => f.name === c.name);
              const fallbackPreview = stagedMatch ? stagedPreviewUrls.get(`${stagedMatch.name}:${stagedMatch.size}`) : null;
              const videoSrc = c.url || fallbackPreview;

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
                    ) : videoSrc ? (
                      <video src={videoSrc} muted preload="metadata" />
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
