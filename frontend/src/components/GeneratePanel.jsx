import { fmt } from '../api/client.js';

const ALL_LANGS = ['RO', 'EN', 'ES', 'TR'];

const AUDIO_MODES = [
  {
    id: 'studio',
    icon: '🎧',
    title: 'Studio pur',
    sub: '100% master curat',
  },
  {
    id: 'blend',
    icon: '🎙️',
    title: 'Studio + Raw',
    sub: 'Master + ambianță live aliniată',
  },
  {
    id: 'raw_drop',
    icon: '⚡',
    title: 'Raw → Drop',
    sub: '2.5s raw live, apoi intră masterul',
  },
];

const PACE_OPTIONS = [
  { id: 'auto', label: 'Auto (mix)' },
  { id: 'fast', label: 'Rapid (1 beat)' },
  { id: 'balanced', label: 'Mediu (2 beat-uri)' },
  { id: 'smooth', label: 'Fluid (4 beat-uri)' },
];

const VIBES = [
  { id: 'auto', label: '✨ Mix viral' },
  { id: 'hype', label: '🔥 Hype / Drop' },
  { id: 'emotional', label: '💔 Emoțional / POV' },
  { id: 'debate', label: '💬 Comentarii' },
  { id: 'curiosity', label: '👀 Curiozitate' },
];

const CONTEXT_PRESETS = [
  'Lansare single nou',
  'Concert live',
  'Soundcheck / Backstage',
  'Preview piesă în curând',
];

const KIND_RO = {
  live_stage: 'Scenă',
  crowd: 'Mulțime',
  backstage: 'Backstage',
  other: 'Altul',
};

export const DEFAULT_GENERATE_PREFS = {
  count: 5,
  langs: ['RO', 'EN', 'ES'],
  lockHook: false,
  quality: 'preview', // 'preview' (720p) | 'export' (1080p)
  lipsyncOnly: true, // true = pure raw->studio lip-sync; false = lip-sync + B-roll mix
  audioMode: 'blend', // 'studio' | 'blend' | 'raw_drop'
  rawAudioMix: 0.22, // 0..0.55 live ambience mixed on synced shots
  pace: 'auto', // 'auto' | 'fast' | 'balanced' | 'smooth'
  clipIds: [], // [] = all ok clips
  vibe: 'auto',
  context: '',
};

export default function GeneratePanel({
  busy,
  hasAnalysis = true,
  clips = [],
  hook,
  prefs = DEFAULT_GENERATE_PREFS,
  onChangePrefs,
  onGenerate,
}) {
  const {
    count,
    langs,
    lockHook,
    quality,
    lipsyncOnly,
    audioMode,
    rawAudioMix,
    pace,
    clipIds,
    vibe,
    context,
  } = {
    ...DEFAULT_GENERATE_PREFS,
    ...prefs,
  };

  const okClips = clips.filter((c) => c.status === 'ok');
  const syncedClips = okClips.filter((c) => c.lip);
  const brollClips = okClips.filter((c) => !c.lip);
  const validClipIdSet = new Set(okClips.map((c) => c.id));
  const activeClipIds = (clipIds || []).filter((id) => validClipIdSet.has(id));
  const isAllClips = activeClipIds.length === 0 || activeClipIds.length === okClips.length;
  const selectedIds = isAllClips ? okClips.map((c) => c.id) : activeClipIds;

  const patch = (next) =>
    onChangePrefs?.({
      count,
      langs,
      lockHook,
      quality,
      lipsyncOnly,
      audioMode,
      rawAudioMix,
      pace,
      clipIds: activeClipIds,
      vibe,
      context,
      ...next,
    });

  const toggleLang = (l) => {
    const nextLangs = langs.includes(l)
      ? langs.length > 1
        ? langs.filter((x) => x !== l)
        : langs
      : [...langs, l];
    patch({ langs: nextLangs });
  };

  const toggleClip = (id) => {
    const cur = isAllClips ? okClips.map((c) => c.id) : [...activeClipIds];
    if (cur.includes(id)) {
      if (cur.length <= 1) return; // keep at least 1 clip selected
      patch({ clipIds: cur.filter((x) => x !== id) });
    } else {
      const next = [...cur, id];
      patch({ clipIds: next.length === okClips.length ? [] : next });
    }
  };

  const bestSynced = syncedClips.reduce(
    (best, c) => ((c.conf || 0) > (best?.conf || 0) ? c : best),
    null
  );

  const mixPct = Math.round((rawAudioMix ?? 0.22) * 100);
  const audioSummary =
    audioMode === 'studio'
      ? 'Studio pur'
      : audioMode === 'raw_drop'
        ? `Intro Raw → Drop (${mixPct}%)`
        : `Studio + ${mixPct}% Raw`;

  return (
    <section className="panel gen-panel" style={{ flex: '1 1 440px' }}>
      <div className="panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 className="h2">Studio de generare</h2>
          <span className="chip">{quality === 'export' ? '1080p HD' : '720p rapid'}</span>
        </div>
        {hasAnalysis && (
          <span className={`chip ${syncedClips.length > 0 ? 'lip' : 'subtle'}`}>
            {syncedClips.length > 0
              ? `⚡ ${syncedClips.length}/${okClips.length} Lip-Sync · max ${Math.round((bestSynced?.conf || 0) * 100)}%`
              : `${okClips.length} clipuri B-roll`}
          </span>
        )}
      </div>

      {/* 1. AUDIO & LIP-SYNC */}
      <div className="gen-card">
        <div className="gen-card-head">
          <span className="lbl">1. Audio & Lip-Sync</span>
          <div className="seg" role="group" aria-label="Mod video Lip-Sync">
            <button
              type="button"
              className={lipsyncOnly ? 'on' : ''}
              onClick={() => patch({ lipsyncOnly: true })}
            >
              🎤 Lip-Sync pur
            </button>
            <button
              type="button"
              className={!lipsyncOnly ? 'on' : ''}
              onClick={() => patch({ lipsyncOnly: false })}
            >
              🎬 Lip-Sync + B-roll
            </button>
          </div>
        </div>

        <div className="mode-grid" role="radiogroup" aria-label="Mod mix audio">
          {AUDIO_MODES.map((m) => {
            const on = audioMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`mode-card ${on ? 'on' : ''}`}
                aria-checked={on}
                role="radio"
                onClick={() =>
                  patch({
                    audioMode: m.id,
                    rawAudioMix: m.id === 'studio' ? 0 : rawAudioMix > 0.04 ? rawAudioMix : 0.22,
                  })
                }
              >
                <div className="mode-card-title">
                  <span>{m.icon}</span> {m.title}
                </div>
                <div className="mode-card-sub">{m.sub}</div>
              </button>
            );
          })}
        </div>

        {audioMode !== 'studio' && (
          <div className="slider-box">
            <div className="slider-head">
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                {audioMode === 'raw_drop'
                  ? 'Ambianță raw păstrată după drop'
                  : 'Nivel audio raw aliniat peste master'}
              </span>
              <span className="chip lip">{mixPct}% raw</span>
            </div>
            <input
              type="range"
              min={audioMode === 'raw_drop' ? '0' : '5'}
              max={audioMode === 'raw_drop' ? '45' : '55'}
              step="1"
              value={mixPct}
              onChange={(e) => patch({ rawAudioMix: Number(e.target.value) / 100 })}
              aria-label="Procent audio raw aliniat"
            />
            <div className="muted" style={{ fontSize: 11 }}>
              {audioMode === 'raw_drop'
                ? 'Primele ~2.5s rulează cu sunet raw live autentic, apoi face crossfade pe masterul de studio sincronizat.'
                : 'Se mixează exclusiv pe cadrele Lip-Sync (cu filtru anti-bass-clash); cadrele B-roll rămân pe studio pur.'}
            </div>
          </div>
        )}
      </div>

      {/* 2. FILTRARE CLIPURI & MONTAJ */}
      <div className="gen-card">
        <div className="gen-card-head">
          <span className="lbl">2. Filtrare clipuri & ritm</span>
          {okClips.length > 1 && (
            <div className="chips" style={{ gap: 6 }}>
              <button
                type="button"
                className={`chip ${isAllClips ? 'on' : 'subtle'}`}
                onClick={() => patch({ clipIds: [] })}
              >
                Toate ({okClips.length})
              </button>
              {syncedClips.length > 0 && brollClips.length > 0 && (
                <button
                  type="button"
                  className={`chip ${
                    !isAllClips &&
                    activeClipIds.length === syncedClips.length &&
                    syncedClips.every((c) => activeClipIds.includes(c.id))
                      ? 'on'
                      : 'subtle'
                  }`}
                  onClick={() => patch({ clipIds: syncedClips.map((c) => c.id) })}
                >
                  Doar Lip-Sync ({syncedClips.length})
                </button>
              )}
            </div>
          )}
        </div>

        {okClips.length > 0 && (
          <div className="clip-filter-list">
            {okClips.map((c) => {
              const checked = selectedIds.includes(c.id);
              const kindLabel = KIND_RO[c.kind] || null;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`clip-pill ${checked ? 'on' : ''}`}
                  onClick={() => toggleClip(c.id)}
                  title={`${c.name}${c.lip ? ` · Lip-Sync ${Math.round((c.conf || 0) * 100)}%` : ' · B-roll'}`}
                >
                  <span className="clip-pill-check">{checked ? '✓' : '+'}</span>
                  <span className="clip-pill-name">{c.name}</span>
                  <span className={`clip-pill-badge ${c.lip ? 'lip' : 'broll'}`}>
                    {c.lip ? `Lip ${Math.round((c.conf || 0) * 100)}%` : kindLabel || 'B-roll'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="gen-split">
          <div>
            <div className="muted" style={{ fontSize: 11, marginBottom: 6, fontWeight: 600 }}>
              Ritm tăieturi
            </div>
            <div className="chips" style={{ gap: 6 }}>
              {PACE_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`chip ${pace === p.id ? 'on' : ''}`}
                  onClick={() => patch({ pace: p.id })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="muted" style={{ fontSize: 11, marginBottom: 6, fontWeight: 600 }}>
              Segment piesă
            </div>
            <div className="chips" style={{ gap: 6 }}>
              <button
                type="button"
                className={`chip ${!lockHook ? 'on' : ''}`}
                onClick={() => patch({ lockHook: false })}
              >
                {lipsyncOnly ? 'Auto (zona raw)' : 'Toate hook-urile'}
              </button>
              {hook && (
                <button
                  type="button"
                  className={`chip ${lockHook ? 'on' : ''}`}
                  onClick={() => patch({ lockHook: true })}
                >
                  Doar {fmt(hook.start)}–{fmt(hook.end)}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. TEXT & EXPORT */}
      <div className="gen-card">
        <div className="gen-card-head">
          <span className="lbl">3. Text viral & export</span>
          <span className="muted" style={{ fontSize: 11 }}>
            AI analizează cadrele + versurile
          </span>
        </div>

        <div className="chips" style={{ gap: 6 }}>
          {VIBES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`chip ${vibe === item.id ? 'on' : ''}`}
              onClick={() => patch({ vibe: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          className="text-input"
          style={{ minHeight: 38, fontSize: 13 }}
          placeholder="Context opțional (ex: piesa iese vineri, filmat la soundcheck...)"
          value={context}
          onChange={(e) => patch({ context: e.target.value })}
          aria-label="Context opțional pentru generarea textului"
        />
        <div className="chips" style={{ gap: 6 }}>
          {CONTEXT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`chip ${context === preset ? 'on' : 'subtle'}`}
              style={{ fontSize: 11, padding: '3px 8px' }}
              onClick={() => patch({ context: context === preset ? '' : preset })}
            >
              + {preset}
            </button>
          ))}
        </div>

        <div className="gen-bottom-row">
          <div>
            <div className="muted" style={{ fontSize: 11, marginBottom: 6, fontWeight: 600 }}>
              Limbi overlay
            </div>
            <div className="chips" style={{ gap: 6 }}>
              {ALL_LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`chip ${langs.includes(l) ? 'on' : ''}`}
                  onClick={() => toggleLang(l)}
                  aria-pressed={langs.includes(l)}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div style={{ minWidth: 135 }}>
            <div className="muted" style={{ fontSize: 11, marginBottom: 6, fontWeight: 600 }}>
              Variante: <strong style={{ color: 'var(--text)' }}>{count}</strong>
            </div>
            <input
              id="nvar"
              type="range"
              min="1"
              max="10"
              value={count}
              style={{ width: '100%' }}
              onChange={(e) => patch({ count: +e.target.value })}
            />
          </div>

          <div>
            <div className="muted" style={{ fontSize: 11, marginBottom: 6, fontWeight: 600 }}>
              Calitate
            </div>
            <div className="seg">
              <button
                type="button"
                className={quality === 'preview' ? 'on' : ''}
                onClick={() => patch({ quality: 'preview' })}
              >
                720p
              </button>
              <button
                type="button"
                className={quality === 'export' ? 'on' : ''}
                onClick={() => patch({ quality: 'export' })}
              >
                1080p
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SUMMARY & CTA */}
      <div className="gen-footer">
        <div className="muted" style={{ fontSize: 12 }}>
          {hasAnalysis ? (
            <>
              <strong style={{ color: 'var(--text-2)' }}>{count}</strong>{' '}
              {count === 1 ? 'variantă' : 'variante'} · {audioSummary}
              {okClips.length > 0 && ` · ${selectedIds.length}/${okClips.length} clipuri`} ·{' '}
              {langs.join('/')}
            </>
          ) : (
            'Creează și analizează mai întâi un proiect pentru a genera variante video.'
          )}
        </div>

        <button
          type="button"
          className="btn primary"
          style={{ width: '100%' }}
          disabled={busy}
          onClick={() =>
            onGenerate({
              count,
              langs,
              quality,
              lipsyncOnly,
              audioMode,
              rawAudioMix: audioMode === 'studio' ? 0 : rawAudioMix,
              clipIds: isAllClips ? null : activeClipIds,
              pace,
              vibe,
              context,
              hookOverride: lockHook ? hook : null,
            })
          }
        >
          {busy ? (
            <>
              <span className="spin" /> &nbsp;Se generează și se randează…
            </>
          ) : hasAnalysis ? (
            `Generează ${count} ${count === 1 ? 'video' : 'videouri'} (${audioSummary})`
          ) : (
            '+ Creează proiect pentru generare'
          )}
        </button>
      </div>
    </section>
  );
}
