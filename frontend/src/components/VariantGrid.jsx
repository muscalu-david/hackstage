import { useMemo, useState } from 'react';

function variantFlags(v) {
  const params = (v.params || '').toLowerCase();
  const shots = v.shots || [];
  const hasLipShot = shots.some((s) => s.lip);
  const angleCount = new Set(shots.map((s) => s.clip_id).filter(Boolean)).size;
  return {
    isMultiCam: params.includes('multi-cam') || angleCount >= 2,
    angleCount,
    isLipSync: params.includes('lip-sync') || hasLipShot,
    hasRawAudio: params.includes('mix raw') || params.includes('intro raw') || params.includes('crossfade'),
    isRawDrop: params.includes('intro raw') || params.includes('crossfade'),
    isCorrected: Boolean(v.corrected),
  };
}

export default function VariantGrid({ variants = [], selected, onSelect, onNotify }) {
  const safeVariants = Array.isArray(variants) ? variants : [];
  const [copiedId, setCopiedId] = useState(null);
  const [langFilter, setLangFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  const availableLangs = useMemo(
    () => Array.from(new Set(safeVariants.map((v) => v?.lang).filter(Boolean))),
    [safeVariants]
  );

  const counts = useMemo(() => {
    let multicam = 0;
    let lip = 0;
    let rawAudio = 0;
    let corrected = 0;
    for (const v of safeVariants) {
      if (!v) continue;
      const f = variantFlags(v);
      if (f.isMultiCam) multicam += 1;
      if (f.isLipSync) lip += 1;
      if (f.hasRawAudio) rawAudio += 1;
      if (f.isCorrected) corrected += 1;
    }
    return { multicam, lip, rawAudio, corrected };
  }, [safeVariants]);

  const effectiveLang = langFilter === 'ALL' || availableLangs.includes(langFilter) ? langFilter : 'ALL';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return safeVariants.filter((v) => {
      if (!v) return false;
      if (effectiveLang !== 'ALL' && v.lang !== effectiveLang) return false;
      const f = variantFlags(v);
      if (typeFilter === 'multicam' && !f.isMultiCam) return false;
      if (typeFilter === 'lip' && !f.isLipSync) return false;
      if (typeFilter === 'raw' && !f.hasRawAudio) return false;
      if (typeFilter === 'corrected' && !f.isCorrected) return false;
      if (q) {
        const hay = `${v.name || ''} ${v.text || ''} ${v.caption || ''} ${v.params || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [safeVariants, effectiveLang, typeFilter, query]);

  const hasActiveFilter = effectiveLang !== 'ALL' || typeFilter !== 'ALL' || query.trim() !== '';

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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="h2">Variante generate</h2>
          <span className="chip">
            {hasActiveFilter ? `${filtered.length} / ${variants.length}` : `${variants.length} gata`}
          </span>
        </div>
        <span className="muted" style={{ fontSize: 13 }}>
          Click pe un card pentru a-l compara cu clipul brut în „Înainte / după”
        </span>
      </div>

      {variants.length > 0 && (
        <div className="filter-bar">
          {availableLangs.length > 1 && (
            <div className="chips" style={{ gap: 6 }}>
              <button
                type="button"
                className={`chip ${effectiveLang === 'ALL' ? 'on' : 'subtle'}`}
                onClick={() => setLangFilter('ALL')}
              >
                Toate limbile
              </button>
              {availableLangs.map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`chip ${effectiveLang === l ? 'on' : 'subtle'}`}
                  onClick={() => setLangFilter(l)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}

          {(counts.multicam > 0 || counts.lip > 0 || counts.rawAudio > 0 || counts.corrected > 0) && (
            <div className="chips" style={{ gap: 6 }}>
              <button
                type="button"
                className={`chip ${typeFilter === 'ALL' ? 'on' : 'subtle'}`}
                onClick={() => setTypeFilter('ALL')}
              >
                Toate
              </button>
              {counts.multicam > 0 && (
                <button
                  type="button"
                  className={`chip ${typeFilter === 'multicam' ? 'on' : 'subtle'}`}
                  onClick={() => setTypeFilter('multicam')}
                >
                  🎥 Multi-Cam ({counts.multicam})
                </button>
              )}
              {counts.lip > 0 && (
                <button
                  type="button"
                  className={`chip ${typeFilter === 'lip' ? 'on' : 'subtle'}`}
                  onClick={() => setTypeFilter('lip')}
                >
                  🎤 Lip-Sync ({counts.lip})
                </button>
              )}
              {counts.rawAudio > 0 && (
                <button
                  type="button"
                  className={`chip ${typeFilter === 'raw' ? 'on' : 'subtle'}`}
                  onClick={() => setTypeFilter('raw')}
                >
                  🎙️ Mix Raw ({counts.rawAudio})
                </button>
              )}
              {counts.corrected > 0 && (
                <button
                  type="button"
                  className={`chip ${typeFilter === 'corrected' ? 'on' : 'subtle'}`}
                  onClick={() => setTypeFilter('corrected')}
                >
                  ✨ Corectate ({counts.corrected})
                </button>
              )}
            </div>
          )}

          {variants.length >= 4 && (
            <input
              type="search"
              className="text-input filter-search"
              placeholder="Caută după text / hook..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filtrează variante după text"
            />
          )}

          {hasActiveFilter && (
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setLangFilter('ALL');
                setTypeFilter('ALL');
                setQuery('');
              }}
            >
              Resetează
            </button>
          )}
        </div>
      )}

      {variants.length === 0 ? (
        <div className="box muted" style={{ textAlign: 'center', padding: '28px 16px' }}>
          Nicio variantă generată încă. Configurează mixul audio, clipurile și stilul de text în „Studio de generare”.
        </div>
      ) : filtered.length === 0 ? (
        <div className="box muted" style={{ textAlign: 'center', padding: '24px 16px' }}>
          Nicio variantă nu corespunde filtrelor curente.
        </div>
      ) : (
        <div className="grid-variants">
          {filtered.map((v) => {
            const first = v.shots?.[0];
            const on = selected?.id === v.id;
            const hasFile = Boolean(v.video_url);
            const isFailed = v.status === 'failed';
            const isRendering = v.status === 'rendering';
            const flags = variantFlags(v);

            return (
              <article key={v.id} className={`variant-card fade-in ${on ? 'active' : ''}`}>
                <button
                  type="button"
                  className={`frame ${on ? 'out' : ''}`}
                  style={{
                    padding: 0,
                    cursor: 'pointer',
                    background: first?.lip ? '#2a1d19' : '#18202c',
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
                  {flags.hasRawAudio && (
                    <span className="chip audio-badge active">
                      {flags.isRawDrop ? '⚡ Raw→Drop' : '🎙️ Raw+Studio'}
                    </span>
                  )}
                  {isRendering && <span className="chip status-tag">randare…</span>}
                  {isFailed && <span className="chip err status-tag">eșuat</span>}
                  {!v.video_url && <div className="ai-tag">AI-assisted edit</div>}
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600 }}>{v.name}</span>
                  {flags.angleCount >= 2 && (
                    <span className="chip broll">🎥 {flags.angleCount} unghiuri</span>
                  )}
                  {v.corrected && <span className="chip lip">corectată</span>}
                </div>

                {v.text && <div className="variant-hook-text">„{v.text}”</div>}

                <div className="muted" style={{ fontSize: 11 }}>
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
                      style={{
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flex: 1,
                      }}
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
