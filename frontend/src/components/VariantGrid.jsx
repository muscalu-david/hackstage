import { useState } from 'react';

export default function VariantGrid({ variants, selected, onSelect, onNotify }) {
  const [copiedId, setCopiedId] = useState(null);

  const copyCaption = async (v) => {
    const parts = [v.text, v.caption, (v.hashtags || []).join(' ')].filter(Boolean);
    const payload = parts.join('\n\n');
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedId(v.id);
      onNotify?.(`Text + hashtag-uri copiate pentru ${v.name}`);
      setTimeout(() => setCopiedId((cur) => (cur === v.id ? null : cur)), 1800);
    } catch {
      onNotify?.('Nu s-a putut copia în clipboard.');
    }
  };

  return (
    <section id="section-variants" className="panel fade-in">
      <div className="panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 className="h2">Variante</h2>
          <span className="chip">{variants.length} generate</span>
        </div>
        <span className="muted">Click pe un card pentru a-l compara în „Înainte / după”</span>
      </div>

      {variants.length === 0 ? (
        <div className="box muted" style={{ textAlign: 'center', padding: '28px 16px' }}>
          Nicio variantă generată încă. Configurează numărul și limbile în panoul „Generează variante” sau sari direct la pasul 4 (Insights).
        </div>
      ) : (
        <div className="grid-variants">
          {variants.map((v) => {
            const first = v.shots?.[0];
            const on = selected?.id === v.id;
            const hasFile = Boolean(v.video_url);
            const isFailed = v.status === 'failed';
            const isRendering = v.status === 'rendering';

            return (
              <article key={v.id} className="variant-card fade-in">
                <button
                  type="button"
                  className={`frame ${on ? 'out' : ''}`}
                  style={{
                    padding: 0,
                    cursor: 'pointer',
                    background: first?.lip ? '#2a1d19' : '#18202c',
                    outline: on ? '2px solid var(--accent)' : 'none',
                  }}
                  onClick={() => onSelect(v)}
                  aria-label={`Previzualizează ${v.name}`}
                >
                  {v.video_url ? (
                    <video
                      src={v.video_url}
                      poster={v.thumbnail_url || undefined}
                      muted
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.1;
                      }}
                    />
                  ) : v.thumbnail_url ? (
                    <img src={v.thumbnail_url} alt={v.name} className="frame-media" />
                  ) : first?.url ? (
                    <video
                      src={first.url}
                      muted
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.1;
                      }}
                    />
                  ) : null}

                  {!v.video_url && <div className="cap">{v.text}</div>}
                  <span className="chip lang-tag">{v.lang}</span>
                  {isRendering && <span className="chip status-tag">randare…</span>}
                  {isFailed && <span className="chip err status-tag">eșuat</span>}
                  <div className="ai-tag">AI-assisted edit</div>
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600 }}>{v.name}</span>
                  {v.corrected && <span className="chip lip">corectată</span>}
                </div>

                <div className="muted" style={{ fontSize: 12 }}>
                  {v.params}
                </div>

                {(v.caption || (v.hashtags && v.hashtags.length > 0)) && (
                  <div className="variant-caption" title={v.caption}>
                    {v.caption}
                    {v.hashtags?.length > 0 && (
                      <div className="variant-tags">{v.hashtags.slice(0, 4).join(' ')}</div>
                    )}
                  </div>
                )}

                <div className="variant-actions">
                  {hasFile ? (
                    <a
                      className="btn small"
                      href={v.video_url}
                      download={`droploop_${v.id}_${v.lang.toLowerCase()}.mp4`}
                      style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}
                    >
                      Descarcă MP4
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn small"
                      style={{ flex: 1 }}
                      onClick={() => {
                        onSelect(v);
                        onNotify?.('Mod Demo local: pornește backend-ul FastAPI pentru export MP4 real.');
                      }}
                    >
                      Previzualizează
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn small"
                    onClick={() => copyCaption(v)}
                    title="Copiază textul și hashtag-urile"
                  >
                    {copiedId === v.id ? 'Copiat ✓' : 'Text'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
