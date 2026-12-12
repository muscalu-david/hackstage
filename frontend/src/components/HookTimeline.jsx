import { useEffect, useMemo, useRef, useState } from 'react';
import { findMulticamWindow, fmt } from '../api/client.js';

const MAX_BARS = 160;

// Musical chord frequencies (F# minor / D / A / E) for sample-mode Web Audio preview
// when no real audio file has been uploaded yet.
const CHORDS = [
  [185.0, 220.0, 277.18], // F#m
  [146.83, 220.0, 293.66], // D
  [220.0, 277.18, 329.63], // A
  [164.81, 246.94, 329.63], // E
];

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

function triggerSynthBeat(ctx, beatIdx, energy) {
  const now = ctx.currentTime;
  const vol = 0.08 + energy * 0.14;

  // Kick on every beat
  const kickOsc = ctx.createOscillator();
  const kickGain = ctx.createGain();
  kickOsc.type = 'sine';
  kickOsc.frequency.setValueAtTime(130 + energy * 30, now);
  kickOsc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
  kickGain.gain.setValueAtTime(vol * 1.4, now);
  kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  kickOsc.connect(kickGain).connect(ctx.destination);
  kickOsc.start(now);
  kickOsc.stop(now + 0.17);

  // Chord stab on beat 1 & 3 (or fuller on high-energy chorus zones)
  const chord = CHORDS[Math.floor(beatIdx / 4) % CHORDS.length];
  if (beatIdx % 2 === 0 || energy > 0.72) {
    const notes = energy > 0.7 ? chord : chord.slice(0, 2);
    for (const freq of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = energy > 0.72 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(vol * 0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);
    }
  }
}

export default function HookTimeline({
  analysis,
  masterUrl,
  clips = [],
  hook,
  plan,
  activeShotIdx = -1,
  onSelectHook,
  onManualHook,
  onSelectShot,
  onCreateProject,
}) {
  const bars = useMemo(() => downsamplePeaks(analysis?.peaks), [analysis?.peaks]);
  const mcWindow = useMemo(() => findMulticamWindow(clips || []), [clips]);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(null);
  const [range, setRange] = useState(null); // { start, end }

  const audioRef = useRef(null);
  const synthCtxRef = useRef(null);
  const rafRef = useRef(0);
  const synthStateRef = useRef({ startedAt: 0, startSec: 0, endSec: 0, lastBeat: -1 });

  const stopPlayback = () => {
    cancelAnimationFrame(rafRef.current);
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (synthCtxRef.current && synthCtxRef.current.state === 'running') {
      synthCtxRef.current.suspend().catch(() => {});
    }
    setPlaying(false);
  };

  // Cleanup audio on unmount or when master changes
  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (audioRef.current) audioRef.current.pause();
      if (synthCtxRef.current) {
        synthCtxRef.current.close().catch(() => {});
        synthCtxRef.current = null;
      }
    };
  }, [masterUrl]);

  // Reset playhead if analysis disappears
  useEffect(() => {
    if (!analysis) {
      stopPlayback();
      setPlayhead(null);
      setRange(null);
    }
  }, [analysis]);

  const startZonePlayback = (startSec, endSec) => {
    if (!analysis) return;
    const clampedStart = Math.max(0, Math.min(analysis.duration, startSec));
    const clampedEnd = Math.max(clampedStart + 0.5, Math.min(analysis.duration, endSec));
    cancelAnimationFrame(rafRef.current);
    setRange({ start: clampedStart, end: clampedEnd });
    setPlayhead(clampedStart);
    setPlaying(true);

    // Path 1: Real uploaded or backend master audio file
    if (masterUrl && audioRef.current) {
      const el = audioRef.current;
      const playNow = () => {
        try {
          el.currentTime = clampedStart;
        } catch {
          // ignore if metadata not yet loaded
        }
        el.play().catch(() => {});
      };
      if (el.readyState >= 1) playNow();
      else el.addEventListener('loadedmetadata', playNow, { once: true });

      const tick = () => {
        if (!audioRef.current) return;
        const cur = audioRef.current.currentTime;
        if (cur >= clampedEnd || audioRef.current.ended) {
          audioRef.current.pause();
          setPlayhead(clampedEnd);
          setPlaying(false);
          return;
        }
        setPlayhead(cur);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
      return;
    }

    // Path 2: Sample/mock fallback (no audio file uploaded yet) using Web Audio API
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!synthCtxRef.current) synthCtxRef.current = new AudioCtx();
    const ctx = synthCtxRef.current;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const bpm = analysis.bpm || 120;
    const beatDur = 60 / bpm;
    synthStateRef.current = {
      startedAt: performance.now(),
      startSec: clampedStart,
      endSec: clampedEnd,
      lastBeat: -1,
    };

    const tickSynth = (now) => {
      const st = synthStateRef.current;
      const cur = st.startSec + (now - st.startedAt) / 1000;
      if (cur >= st.endSec) {
        setPlayhead(st.endSec);
        setPlaying(false);
        return;
      }
      setPlayhead(cur);

      const beatIdx = Math.floor(cur / beatDur);
      if (beatIdx !== st.lastBeat) {
        st.lastBeat = beatIdx;
        const peakIdx = Math.min(
          bars.length - 1,
          Math.max(0, Math.floor((cur / Math.max(1, analysis.duration)) * bars.length))
        );
        const energy = bars[peakIdx] ?? 0.5;
        triggerSynthBeat(ctx, beatIdx, energy);
      }

      rafRef.current = requestAnimationFrame(tickSynth);
    };
    rafRef.current = requestAnimationFrame(tickSynth);
  };

  const togglePlayCurrent = () => {
    if (playing) {
      stopPlayback();
      return;
    }
    if (!hook) return;
    startZonePlayback(hook.start, hook.end);
  };

  if (!analysis) {
    return (
      <section
        id="section-timeline"
        className="panel"
        style={{ flex: '999 1 640px', justifyContent: 'center', alignItems: 'center', minHeight: 300, textAlign: 'center' }}
      >
        <h2 className="h2">Analiza piesei</h2>
        <p className="muted" style={{ margin: 0, maxWidth: 440 }}>
          Niciun master analizat încă. Aici apar waveform-ul interactiv cu redare audio, cele 3 hook-uri candidate, clipurile aliniate și planul de shot-uri pe beat.
        </p>
        {onCreateProject && (
          <div className="chips" style={{ justifyContent: 'center', marginTop: 4 }}>
            <button type="button" className="btn primary small" onClick={onCreateProject}>
              + Creează proiect
            </button>
          </div>
        )}
      </section>
    );
  }

  const { duration, bpm, hooks } = analysis;
  const barDuration = (60 / (bpm || 120)) * 4;
  const hookWindow = Math.min(duration, 8 * barDuration);
  const pct = (t) => Math.max(0, Math.min(100, (t / duration) * 100));
  const isIn = (t) => hook && t >= hook.start && t < hook.end;

  // Click pe forma de undă: mută hook-ul manual (8 măsuri, aliniat la măsură) și pornește sunetul din acea zonă.
  const onWaveClick = (e) => {
    if (e.target.closest('.hook')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * duration;
    const snapped = Math.round(t / barDuration) * barDuration;
    const start = Math.max(0, Math.min(duration - hookWindow, snapped));
    const end = start + hookWindow;
    onManualHook({
      id: 'manual',
      start,
      end,
      score: null,
      reason: 'Interval ales manual pe forma de undă, aliniat la început de măsură.',
      lyrics: '',
    });
    startZonePlayback(start, end);
  };

  const onHookClick = (h) => {
    if (h.id !== 'manual') onSelectHook(h.id);
    if (playing && hook?.id === h.id) {
      stopPlayback();
    } else {
      startZonePlayback(h.start, h.end);
    }
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => fmt(f * duration));
  const aligned = (clips || []).filter((c) => c.align && c.status === 'ok');
  const shownHooks = hook?.id === 'manual' ? [...hooks, hook] : hooks;
  const lyricsText = hook?.lyrics || analysis.lyrics;
  const hookBars = hook ? Math.max(1, Math.round((hook.end - hook.start) / barDuration)) : 8;

  return (
    <section id="section-timeline" className="panel fade-in" style={{ flex: '999 1 640px', gap: 20 }}>
      {masterUrl && <audio ref={audioRef} src={masterUrl} preload="auto" />}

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
          {mcWindow && (
            <button
              type="button"
              className="chip on"
              title="Selectează și ascultă zona unde mai multe camere au filmat simultan"
              onClick={() => {
                const start = Math.max(0, mcWindow.start);
                const end = Math.min(duration, mcWindow.end, start + 16);
                onManualHook?.({
                  id: 'manual',
                  start: Number(start.toFixed(2)),
                  end: Number(end.toFixed(2)),
                  score: 0.95,
                  reason: `Zonă Multi-Cam (${mcWindow.cameras} unghiuri filmate simultan).`,
                  lyrics: '',
                });
                startZonePlayback(start, end);
              }}
            >
              🎥 Multi-Cam ({mcWindow.cameras} camere · {fmt(mcWindow.start)}–{fmt(mcWindow.end)})
            </button>
          )}
          {onCreateProject && (
            <button type="button" className="btn small" onClick={onCreateProject}>
              Fișiere ({clips.length})
            </button>
          )}
        </div>
      </div>

      <div>
        <div className="wave-toolbar">
          <div className="lbl">
            Master · click pe orice zonă sau hook pentru audiție
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="chip subtle" title={masterUrl ? 'Redă fișierul master încărcat' : 'Nu ai încărcat un MP3/WAV: redă un synth preview sincronizat pe energie și BPM'}>
              {masterUrl ? '🔊 Master audio' : '🎹 Preview synth'}
            </span>
            {playhead != null && (
              <span className="mono">
                {fmt(playhead)} / {fmt(range?.end ?? hook?.end ?? duration)}
              </span>
            )}
            <button
              type="button"
              className={`btn small ${playing ? 'primary' : ''}`}
              onClick={togglePlayCurrent}
              disabled={!hook}
            >
              {playing ? '⏸ Pauză' : '▶ Ascultă zona'}
            </button>
          </div>
        </div>

        <div className="wave" onClick={onWaveClick} role="region" aria-label="Waveform audio interactiv">
          {shownHooks.map((h, i) => (
            <button
              key={h.id}
              type="button"
              className={`hook ${hook?.id === h.id ? 'sel' : ''}`}
              style={{ left: `${pct(h.start)}%`, width: `${pct(h.end - h.start)}%`, padding: 0 }}
              onClick={() => onHookClick(h)}
              aria-label={h.id === 'manual' ? 'Ascultă hook manual' : `Ascultă Hook ${i + 1}`}
            >
              <span>
                {playing && hook?.id === h.id ? '🔊 ' : ''}
                {h.id === 'manual' ? 'manual' : `#${i + 1}${h.score != null ? ` · ${h.score.toFixed(2)}` : ''}`}
              </span>
            </button>
          ))}
          <div className="wave-bars">
            {bars.map((p, i) => {
              const t = (i / Math.max(1, bars.length)) * duration;
              const passed = playhead != null && hook && t >= hook.start && t <= playhead;
              return (
                <div
                  key={i}
                  style={{
                    height: Math.max(6, p * 82),
                    background: passed ? '#fff' : isIn(t) ? 'var(--accent)' : '#3a3f48',
                  }}
                />
              );
            })}
          </div>
          {playhead != null && (
            <div className="playhead" style={{ left: `${pct(playhead)}%` }} />
          )}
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
                    {playhead != null && (
                      <div className="lane-playhead" style={{ left: `${pct(playhead)}%` }} />
                    )}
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
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  onSelectHook(hooks[0].id);
                  startZonePlayback(hooks[0].start, hooks[0].end);
                }}
              >
                Înapoi la #1
              </button>
            )}
          </div>

          {lyricsText && <div style={{ color: 'var(--text-2)', fontStyle: 'italic' }}>{lyricsText}</div>}
          {hook.reason && <div className="muted">AI: {hook.reason}</div>}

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
