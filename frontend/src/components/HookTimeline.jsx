import { useMemo } from 'react';
import { fmt } from '../api/client.js';

const MAX_BARS = 160;

function downsamplePeaks(peaks) {
  if (!peaks || peaks.length <= MAX_BARS) return peaks || [];
  const out = [];
  const step = peaks.length / MAX_BARS;
  for (let i = 0; i < MAX_BARS; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let maxVal = 0;
    for (let j = start; j < end && j < peaks.length; j++) {
      if (peaks[j] > maxVal) maxVal = peaks[j];
    }
    out.push(maxVal);
  }
  return out;
}

export default function HookTimeline({
  analysis,
  clips,
  hook,
  plan,
  activeShotIdx = -1,
  onSelectHook,
  onManualHook,
  onSelectShot,
  onSample,
  onGoArchive,
}) {
  const bars = useMemo(() => downsamplePeaks(analysis?.peaks), [analysis?.peaks]);

  if (!analysis) {
    return (
      <section
        id="section-timeline"
        className="panel"
        style={{ flex: '999 1 640px', justifyContent: 'center', alignItems: 'center', minHeight: 300, textAlign: 'center' }}
      >
        <h2 className="h2">Analiza piesei</h2>
        <p className="muted" style={{ margin: 0, maxWidth: 440 }}>
          Niciun master analizat încă. Aici apar waveform-ul, cele 3 hook-uri candidate, clipurile aliniate pe master și planul de shot-uri pe beat.
        </p>
        <div className="chips" style={{ justifyContent: 'center', marginTop: 4 }}>
          {onSample && (
            <button type="button" className="btn primary small" onClick={onSample}>
              Load sample project
            </button>
          )}
          {onGoArchive && (
            <button type="button" className="btn small" onClick={onGoArchive}>
              Mergi la Arhivă
            </button>
          )}
        </div>
      </section>
    );
  }

  const { duration, bpm, hooks } = analysis;
  const barDuration = (60 / (bpm || 120)) * 4;
  const hookWindow = Math.min(duration, 8 * barDuration);
  const pct = (t) => Math.max(0, Math.min(100, (t / duration) * 100));
  const isIn = (t) => hook && t >= hook.start && t < hook.end;

  // Click pe forma de undă: mută hook-ul manual (8 măsuri, aliniat la măsură).
  const onWaveClick = (e) => {
    if (e.target.closest('.hook')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * duration;
    const snapped = Math.round(t / barDuration) * barDuration;
    const start = Math.max(0, Math.min(duration - hookWindow, snapped));
    onManualHook({
      id: 'manual',
      start,
      end: start + hookWindow,
      score: null,
      reason: 'Interval ales manual pe forma de undă, aliniat la început de măsură.',
      lyrics: '',
    });
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => fmt(f * duration));
  const aligned = clips.filter((c) => c.align && c.status === 'ok');
  const shownHooks = hook?.id === 'manual' ? [...hooks, hook] : hooks;
  const lyricsText = hook?.lyrics || analysis.lyrics;
  const hookBars = hook ? Math.max(1, Math.round((hook.end - hook.start) / barDuration)) : 8;

  return (
    <section id="section-timeline" className="panel fade-in" style={{ flex: '999 1 640px', gap: 20 }}>
      <div className="panel-head">
        <h2 className="h2">Analiza piesei</h2>
        <div className="chips">
          <span className="chip">{bpm} BPM</span>
          <span className="chip">
            <i style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }} />
            Lip-sync
          </span>
          <span className="chip">
            <i style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--broll)' }} />
            B-roll
          </span>
        </div>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Master · hook-uri candidate (click pe undă = mută hook-ul manual)
        </div>
        <div className="wave" onClick={onWaveClick}>
          {shownHooks.map((h, i) => (
            <button
              key={h.id}
              type="button"
              className={`hook ${hook?.id === h.id ? 'sel' : ''}`}
              style={{ left: `${pct(h.start)}%`, width: `${pct(h.end - h.start)}%`, padding: 0 }}
              onClick={() => h.id !== 'manual' && onSelectHook(h.id)}
              aria-label={h.id === 'manual' ? 'Hook manual' : `Hook ${i + 1}`}
            >
              <span>{h.id === 'manual' ? 'manual' : `#${i + 1}${h.score != null ? ` · ${h.score.toFixed(2)}` : ''}`}</span>
            </button>
          ))}
          <div className="wave-bars">
            {bars.map((p, i) => {
              const t = (i / Math.max(1, bars.length)) * duration;
              return (
                <div
                  key={i}
                  style={{
                    height: Math.max(6, p * 82),
                    background: isIn(t) ? 'var(--accent)' : '#3a3f48',
                  }}
                />
              );
            })}
          </div>
        </div>
        <div className="ticks">
          {ticks.map((label, idx) => (
            <span key={idx}>{label}</span>
          ))}
        </div>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Clipuri aliniate pe master ({aligned.length}/{clips.length})
        </div>
        {aligned.length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>
            Niciun clip aliniat încă — clipurile disponibile vor fi folosite ca B-roll.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 168, overflowY: 'auto' }}>
            {aligned.map((c) => {
              const start = c.align.master_start ?? c.align.start ?? 0;
              const end = c.align.end ?? start + (c.align.duration || 0);
              return (
                <div key={c.id} className="lane">
                  <span className="lane-name" title={`${c.name} (${fmt(start)}–${fmt(end)})`}>
                    {c.name}
                  </span>
                  <div className="lane-track">
                    {hook && (
                      <div
                        className="lane-hook-guide"
                        style={{ left: `${pct(hook.start)}%`, width: `${pct(hook.end - hook.start)}%` }}
                      />
                    )}
                    <div
                      style={{
                        left: `${pct(start)}%`,
                        width: `${Math.max(1, pct(end - start))}%`,
                        background: c.lip ? 'var(--accent)' : 'var(--broll)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {hook && (
        <div className="box" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <div>
              <span className="lbl">Hook ales</span>
              <span style={{ fontWeight: 600, marginLeft: 8 }}>
                {fmt(hook.start)} – {fmt(hook.end)} · {hookBars} măsuri ({Math.round(hook.end - hook.start)}s)
              </span>
            </div>
            {hook.id === 'manual' && hooks[0] && (
              <button type="button" className="btn small" onClick={() => onSelectHook(hooks[0].id)}>
                Înapoi la #1
              </button>
            )}
          </div>

          {lyricsText && <div style={{ color: 'var(--text-2)', fontStyle: 'italic' }}>{lyricsText}</div>}
          {hook.reason && <div className="muted">Claude: {hook.reason}</div>}

          <div className="lbl">
            Plan de montaj · {plan.length} shot-uri {onSelectShot ? '(click pe un shot pentru previzualizare)' : ''}
          </div>
          <div className="shots">
            {plan.map((s) => {
              const label = (s.clip_name || s.clip_id || '').replace(/\.(mov|mp4|m4v|webm)$/i, '').slice(-4);
              return (
                <button
                  key={s.i}
                  type="button"
                  className={`shot ${activeShotIdx === s.i ? 'active' : ''}`}
                  title={`#${s.i + 1} · ${s.clip_name} · ${fmt(s.start)} (${s.lip ? 'lip-sync' : 'B-roll'})`}
                  style={{ background: s.lip ? 'var(--accent)' : 'var(--broll)' }}
                  onClick={() => onSelectShot?.(s.i)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
