import { findMulticamWindow, fmt } from '../api/client.js';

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
    title: 'Crossfade Raw ↔ Studio',
    sub: 'Automatizare tranziție pe bară',
  },
];

const TEXT_STYLES = [
  { id: 'auto', label: 'Automat' },
  { id: 'lyric', label: 'Vers din piesă' },
  { id: 'story', label: 'Natural / Jurnal' },
  { id: 'live', label: 'Live / Concert' },
  { id: 'question', label: 'Întrebare scurtă' },
  { id: 'none', label: 'Fără text' },
];

const CONTEXT_PRESETS = [
  'Prima dată live',
  'Iese vineri',
  'Din backstage',
  'Refrenul nou',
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
  multicam: true, // true = editorial cuts across >=2 simultaneously filmed angles on downbeats
  audioMode: 'blend', // 'studio' | 'blend' | 'raw_drop'
  rawAudioMix: 0.22, // 0..0.55 live ambience mixed on synced shots
  dropAt: 2.5, // seconds from clip start where raw<->studio crossfade starts
  crossfade: 0.5, // seconds duration of the crossfade ramp
  fadeDirection: 'raw_to_studio', // 'raw_to_studio' | 'studio_to_raw'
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
  onCancel,
}) {
  const {
    count,
    langs,
    lockHook,
    quality,
    lipsyncOnly,
    multicam,
    audioMode,
    rawAudioMix,
    dropAt,
    crossfade,
    fadeDirection,
    pace,
    clipIds,
    vibe,
    context,
  } = {
    ...DEFAULT_GENERATE_PREFS,
    ...prefs,
  };

  const okClips = (clips || []).filter((c) => c && c.status === 'ok');
  const syncedClips = okClips.filter((c) => c.lip);
  const brollClips = okClips.filter((c) => !c.lip);
  const validClipIdSet = new Set(okClips.map((c) => c.id));
  const activeClipIds = (clipIds || []).filter((id) => validClipIdSet.has(id));
  const isAllClips = activeClipIds.length === 0 || activeClipIds.length === okClips.length;
  const selectedIds = isAllClips ? okClips.map((c) => c.id) : activeClipIds;
  const selectedClips = okClips.filter((c) => selectedIds.includes(c.id));
  const mcWindow = findMulticamWindow(selectedClips);

  const estDur = Math.max(
    6,
    Math.min(
      20,
      lockHook && hook
        ? hook.end - hook.start
        : multicam && mcWindow
          ? Math.min(16, mcWindow.end - mcWindow.start)
          : hook
            ? hook.end - hook.start
            : 15
    )
  );
  const safeDropAt = Math.max(0.3, Math.min(estDur - 0.5, Number(dropAt ?? 2.5)));
  const safeCrossfade = Math.max(0.1, Math.min(4.0, estDur - safeDropAt, Number(crossfade ?? 0.5)));

  const patch = (next) =>
    onChangePrefs?.({
      count,
      langs,
      lockHook,
      quality,
      lipsyncOnly,
      multicam,
      audioMode,
      rawAudioMix,
      dropAt: safeDropAt,
      crossfade: safeCrossfade,
      fadeDirection,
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
  const fadeEnd = Math.min(estDur, safeDropAt + safeCrossfade);
  const xPos = (sec) => (Math.max(0, Math.min(estDur, sec)) / estDur) * 320;
  const yPos = (lvl) => 60 - Math.max(0, Math.min(1, lvl)) * 52;
  const postLvl = Math.max(0, Math.min(0.45, rawAudioMix ?? 0.22));
  const isReverse = fadeDirection === 'studio_to_raw';
  const rawPts = isReverse
    ? `0,${yPos(postLvl)} ${xPos(safeDropAt).toFixed(1)},${yPos(postLvl)} ${xPos(fadeEnd).toFixed(1)},${yPos(1)} 320,${yPos(1)}`
    : `0,${yPos(1)} ${xPos(safeDropAt).toFixed(1)},${yPos(1)} ${xPos(fadeEnd).toFixed(1)},${yPos(postLvl)} 320,${yPos(postLvl)}`;
  const masterPts = isReverse
    ? `0,${yPos(0.96)} ${xPos(safeDropAt).toFixed(1)},${yPos(0.96)} ${xPos(fadeEnd).toFixed(1)},${yPos(0.22)} 320,${yPos(0.22)}`
    : `0,${yPos(0.18)} ${xPos(safeDropAt).toFixed(1)},${yPos(0.18)} ${xPos(fadeEnd).toFixed(1)},${yPos(0.96)} 320,${yPos(0.96)}`;

  const handleFadePointer = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const sec = Number(Math.max(0.3, Math.min(estDur - 0.5, frac * estDur)).toFixed(1));
    patch({ dropAt: sec });
  };

  const audioSummary =
    audioMode === 'studio'
      ? 'Studio pur'
      : audioMode === 'raw_drop'
        ? `${isReverse ? 'Studio→Raw' : 'Raw→Studio'} @${safeDropAt.toFixed(1)}s (${safeCrossfade.toFixed(1)}s)`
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

      {/* 1. VIDEO MULTI-CAM & AUDIO */}
      <div className="gen-card">
        <div className="gen-card-head">
          <span className="lbl">1. Mod video & Audio</span>
          <div className="seg" role="group" aria-label="Mod video">
            <button
              type="button"
              className={multicam ? 'on' : ''}
              onClick={() => patch({ multicam: true, lipsyncOnly: true })}
              title="Cut-uri editoriale pe downbeats între 2+ camere filmate simultan"
            >
              🎥 Multi-Cam
            </button>
            <button
              type="button"
              className={!multicam && lipsyncOnly ? 'on' : ''}
              onClick={() => patch({ multicam: false, lipsyncOnly: true })}
            >
              🎤 Lip-Sync
            </button>
            <button
              type="button"
              className={!multicam && !lipsyncOnly ? 'on' : ''}
              onClick={() => patch({ multicam: false, lipsyncOnly: false })}
            >
              🎬 + B-roll
            </button>
          </div>
        </div>

        {hasAnalysis && (multicam || mcWindow) && (
          <div className={`cache-hint ${mcWindow ? '' : 'subtle-hint'}`} style={{ fontSize: 12, padding: '8px 10px' }}>
            {mcWindow ? (
              <>
                <strong>🎥 {mcWindow.cameras} unghiuri simultane detectate</strong> ({fmt(mcWindow.start)}–{fmt(mcWindow.end)}) ·{' '}
                {multicam
                  ? 'tăieturi automate pe downbeats cu contrast de încadrare (prim-plan ↔ plan larg) și evitare obstrucții.'
                  : 'activează Multi-Cam pentru a comuta dinamic între camere pe același moment.'}
              </>
            ) : (
              'Încarcă minim 2 clipuri filmate simultan din unghiuri diferite pentru cut-uri Multi-Cam sincronizate (altfel rămâne Lip-Sync curat).'
            )}
          </div>
        )}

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

        {audioMode === 'blend' && (
          <div className="slider-box">
            <div className="slider-head">
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Nivel audio raw aliniat peste master
              </span>
              <span className="chip lip">{mixPct}% raw</span>
            </div>
            <input
              type="range"
              min="5"
              max="55"
              step="1"
              value={mixPct}
              onChange={(e) => patch({ rawAudioMix: Number(e.target.value) / 100 })}
              aria-label="Procent audio raw aliniat"
            />
            <div className="muted" style={{ fontSize: 11 }}>
              Se mixează exclusiv pe cadrele Lip-Sync (cu filtru anti-bass-clash); cadrele B-roll rămân pe studio pur.
            </div>
          </div>
        )}

        {audioMode === 'raw_drop' && (
          <div className="xfade-box">
            <div className="slider-head" style={{ flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>
                Automatizare Crossfade Raw ↔ Master
              </span>
              <div className="seg" role="group" aria-label="Direcție crossfade">
                <button
                  type="button"
                  className={!isReverse ? 'on' : ''}
                  onClick={() => patch({ fadeDirection: 'raw_to_studio' })}
                >
                  Raw → Studio
                </button>
                <button
                  type="button"
                  className={isReverse ? 'on' : ''}
                  onClick={() => patch({ fadeDirection: 'studio_to_raw' })}
                >
                  Studio → Raw
                </button>
              </div>
            </div>

            <div className="chips" style={{ gap: 6 }}>
              <button
                type="button"
                className="chip subtle"
                onClick={() => patch({ dropAt: 2.0, crossfade: 0.2, fadeDirection: 'raw_to_studio' })}
              >
                ⚡ Drop brusc (2.0s)
              </button>
              <button
                type="button"
                className="chip subtle"
                onClick={() => patch({ dropAt: 2.5, crossfade: 0.6, fadeDirection: 'raw_to_studio' })}
              >
                🎚️ Auto pe beat (2.5s)
              </button>
              <button
                type="button"
                className="chip subtle"
                onClick={() => patch({ dropAt: 2.0, crossfade: 2.2, fadeDirection: 'raw_to_studio' })}
              >
                🌊 Fade lent (2.2s)
              </button>
              <button
                type="button"
                className="chip subtle"
                onClick={() =>
                  patch({
                    dropAt: Number(Math.max(3.0, estDur - 3.5).toFixed(1)),
                    crossfade: 1.5,
                    fadeDirection: 'studio_to_raw',
                  })
                }
              >
                🎬 Outro live
              </button>
            </div>

            <div
              className="xfade-graph"
              role="slider"
              aria-label="Bară vizuală de automatizare crossfade — trage pentru a muta momentul tranziției"
              aria-valuemin={0.3}
              aria-valuemax={Number((estDur - 0.5).toFixed(1))}
              aria-valuenow={safeDropAt}
              tabIndex={0}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleFadePointer(e);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleFadePointer(e);
              }}
            >
              <svg viewBox="0 0 320 68" preserveAspectRatio="none">
                <line x1="0" y1="8" x2="320" y2="8" stroke="#262a31" strokeDasharray="3 3" />
                <line x1="0" y1="34" x2="320" y2="34" stroke="#262a31" strokeDasharray="3 3" />
                <line x1="0" y1="60" x2="320" y2="60" stroke="#262a31" />
                <rect
                  x={xPos(safeDropAt)}
                  y="4"
                  width={Math.max(4, xPos(fadeEnd) - xPos(safeDropAt))}
                  height="60"
                  fill="#ff5c3926"
                />
                <polyline fill="none" stroke="#6ea8fe" strokeWidth="2.4" points={masterPts} />
                <polyline fill="none" stroke="#ff5c39" strokeWidth="2.4" points={rawPts} />
                <line
                  x1={xPos(safeDropAt)}
                  y1="2"
                  x2={xPos(safeDropAt)}
                  y2="64"
                  stroke="#ffffffcc"
                  strokeWidth="1.5"
                />
                <circle cx={xPos(safeDropAt)} cy={yPos(isReverse ? 0.96 : 1)} r="4" fill="#fff" />
              </svg>
              <div className="xfade-legend">
                <span>
                  <i style={{ background: '#ff5c39' }} /> Raw live
                </span>
                <span>
                  <i style={{ background: '#6ea8fe' }} /> Studio master
                </span>
                <span className="mono" style={{ marginLeft: 'auto' }}>
                  {safeDropAt.toFixed(1)}s → {fadeEnd.toFixed(1)}s / {estDur.toFixed(0)}s
                </span>
              </div>
            </div>

            <div className="xfade-sliders">
              <label className="xfade-slider-item">
                <div className="slider-head">
                  <span>Start tranziție</span>
                  <strong className="mono">{safeDropAt.toFixed(1)}s</strong>
                </div>
                <input
                  type="range"
                  min="0.3"
                  max={Number((estDur - 0.5).toFixed(1))}
                  step="0.1"
                  value={safeDropAt}
                  onChange={(e) => patch({ dropAt: Number(e.target.value) })}
                />
              </label>

              <label className="xfade-slider-item">
                <div className="slider-head">
                  <span>Durată crossfade</span>
                  <strong className="mono">{safeCrossfade.toFixed(1)}s</strong>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="4.0"
                  step="0.1"
                  value={safeCrossfade}
                  onChange={(e) => patch({ crossfade: Number(e.target.value) })}
                />
              </label>

              <label className="xfade-slider-item">
                <div className="slider-head">
                  <span>Ambianță raw</span>
                  <strong className="mono">{mixPct}%</strong>
                </div>
                <input
                  type="range"
                  min="0"
                  max="45"
                  step="1"
                  value={mixPct}
                  onChange={(e) => patch({ rawAudioMix: Number(e.target.value) / 100 })}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* 2. CLIPURI & SEGMENT */}
      <div className="gen-card">
        <div className="gen-card-head">
          <span className="lbl">2. Clipuri & segment</span>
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
              {multicam
                ? 'Auto (fereastra Multi-Cam)'
                : lipsyncOnly
                  ? 'Auto (zona raw)'
                  : 'Toate hook-urile'}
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

      {/* 3. TEXT PE VIDEO & EXPORT */}
      <div className="gen-card">
        <div className="gen-card-head">
          <span className="lbl">3. Text pe video & export</span>
          <span className="muted" style={{ fontSize: 11 }}>
            Din audio masteruit, versuri și imagini
          </span>
        </div>

        <div className="chips" style={{ gap: 6 }}>
          {TEXT_STYLES.map((item) => (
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

        {vibe !== 'none' && (
          <>
            <input
              type="text"
              className="text-input"
              style={{ minHeight: 38, fontSize: 13 }}
              placeholder="Detaliu opțional (ex: concert Cluj, iese vineri, prima dată live...)"
              value={context}
              onChange={(e) => patch({ context: e.target.value })}
              aria-label="Detaliu opțional pentru textul de pe video"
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
                  {preset}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="gen-bottom-row">
          {vibe !== 'none' && (
            <div>
              <div className="muted" style={{ fontSize: 11, marginBottom: 6, fontWeight: 600 }}>
                Limbă text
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
          )}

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
              {vibe === 'none' ? 'Fără text' : langs.join('/')}
            </>
          ) : (
            'Creează și analizează mai întâi un proiect pentru a genera variante video.'
          )}
        </div>

        {busy ? (
          <div className="gen-cta-row">
            <button type="button" className="btn primary" style={{ flex: 1 }} disabled>
              <span className="spin" /> &nbsp;Se generează și se randează…
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => onCancel?.()}
              title="Oprește generarea curentă imediat"
            >
              ■ Oprește
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn primary"
            style={{ width: '100%' }}
            onClick={() =>
              onGenerate({
                count,
                langs,
                quality,
                lipsyncOnly,
                multicam,
                audioMode,
                rawAudioMix: audioMode === 'studio' ? 0 : rawAudioMix,
                dropAt: safeDropAt,
                crossfade: safeCrossfade,
                fadeDirection,
                clipIds: isAllClips ? null : activeClipIds,
                pace: 'auto',
                vibe,
                context,
                hookOverride: lockHook ? hook : null,
              })
            }
          >
            {hasAnalysis
              ? `Generează ${count} ${count === 1 ? 'video' : 'videouri'} (${audioSummary})`
              : '+ Creează proiect pentru generare'}
          </button>
        )}
      </div>
    </section>
  );
}
