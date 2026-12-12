import { useEffect, useMemo, useRef, useState } from 'react';
import { fmt } from '../api/client.js';

// Momentul „wow” din demo: clip brut (audio live de telefon) vs rezultat DropLoop (audio de studio sincronizat).
// Suportă atât video randat real (/files/...mp4), cât și previzualizare live pe planul de shot-uri.
export default function VideoCompare({ project, source, jumpToShot, onActiveShotChange }) {
  const [t, setT] = useState(0);
  const [seekSeq, setSeekSeq] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioSide, setAudioSide] = useState('out'); // 'raw' | 'out'
  const [beat, setBeat] = useState(0);
  const [rawClipId, setRawClipId] = useState('');

  const raf = useRef(0);
  const t0 = useRef(0);
  const outVideoRef = useRef(null);
  const masterAudioRef = useRef(null);

  const bpm = project?.analysis?.bpm || 120;
  const beatDur = 60 / bpm;

  const shots = source.shots || [];
  const hookStart = shots[0]?.start ?? source.hookStart ?? 0;
  const total = useMemo(() => {
    if (shots.length) return Math.max(1, shots[shots.length - 1].end - hookStart);
    return 16;
  }, [shots, hookStart]);

  const rawCandidates = useMemo(() => {
    const clips = (project?.clips || []).filter((c) => c.status !== 'failed');
    return [...clips].sort((a, b) => (b.lip ? 1 : 0) - (a.lip ? 1 : 0));
  }, [project?.clips]);

  const rawClip = useMemo(() => {
    if (rawClipId) {
      const found = rawCandidates.find((c) => c.id === rawClipId);
      if (found) return found;
    }
    return rawCandidates[0] || null;
  }, [rawCandidates, rawClipId]);

  const hasRenderedVideo = Boolean(source.videoUrl);
  const canPlay = hasRenderedVideo || shots.length > 0;

  // Reset playback when switching variant/hook
  useEffect(() => {
    setT(0);
    setPlaying(false);
    setSeekSeq((n) => n + 1);
    if (outVideoRef.current) {
      outVideoRef.current.pause();
      outVideoRef.current.currentTime = 0;
    }
    if (masterAudioRef.current) {
      masterAudioRef.current.pause();
    }
  }, [source.label, source.videoUrl, hookStart]);

  // Jump to shot clicked from HookTimeline
  useEffect(() => {
    if (jumpToShot == null || jumpToShot.idx == null) return;
    const target = shots[jumpToShot.idx];
    if (!target) return;
    const nt = Math.max(0, target.start - hookStart);
    setT(nt);
    setSeekSeq((n) => n + 1);
    if (outVideoRef.current) outVideoRef.current.currentTime = nt;
    if (masterAudioRef.current) masterAudioRef.current.currentTime = hookStart + nt;
  }, [jumpToShot, shots, hookStart]);

  // Master audio sync for unrendered plan preview
  useEffect(() => {
    const audio = masterAudioRef.current;
    if (!audio || hasRenderedVideo || !project?.master?.url) return;
    audio.muted = audioSide !== 'out';
    if (playing) {
      if (Math.abs(audio.currentTime - (hookStart + t)) > 0.35) {
        try {
          audio.currentTime = hookStart + t;
        } catch {
          // ignore before metadata
        }
      }
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [playing, audioSide, hasRenderedVideo, project?.master?.url, hookStart, seekSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real rendered MP4 playback control
  useEffect(() => {
    const vid = outVideoRef.current;
    if (!vid || !hasRenderedVideo) return;
    vid.muted = audioSide !== 'out';
    if (playing) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [playing, audioSide, hasRenderedVideo]);

  // Clock for shot-based preview (when no rendered MP4 yet)
  useEffect(() => {
    if (!playing || hasRenderedVideo) return;
    t0.current = performance.now() - t * 1000;
    const tick = (now) => {
      const nt = (now - t0.current) / 1000;
      if (nt >= total) {
        setT(total);
        setPlaying(false);
        return;
      }
      setT(nt);
      setBeat(Math.floor(nt / beatDur));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, hasRenderedVideo, total, beatDur]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = shots.find((s) => s.start - hookStart <= t && s.end - hookStart > t) || shots[shots.length - 1] || null;

  useEffect(() => {
    onActiveShotChange?.(playing && cur ? cur.i : -1);
  }, [playing, cur?.i]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    if (!playing && t >= total - 0.05) {
      setT(0);
      setSeekSeq((n) => n + 1);
      if (outVideoRef.current) outVideoRef.current.currentTime = 0;
      if (masterAudioRef.current) masterAudioRef.current.currentTime = hookStart;
    }
    setPlaying((p) => !p);
  };

  const seek = (nt) => {
    const clamped = Math.max(0, Math.min(total, nt));
    setT(clamped);
    setSeekSeq((n) => n + 1);
    t0.current = performance.now() - clamped * 1000;
    if (outVideoRef.current) outVideoRef.current.currentTime = clamped;
    if (masterAudioRef.current) masterAudioRef.current.currentTime = hookStart + clamped;
  };

  const progressPct = total > 0 ? Math.min(100, (t / total) * 100) : 0;

  return (
    <section id="section-compare" className="panel" style={{ flex: '1 1 620px' }}>
      <div className="panel-head">
        <div>
          <h2 className="h2">Înainte / după</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {source.label} {hasRenderedVideo ? '· MP4 randat' : '· preview plan pe beat'}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div className="seg" role="group" aria-label="Sursă audio activă">
            <button
              type="button"
              className={audioSide === 'raw' ? 'on' : ''}
              onClick={() => setAudioSide('raw')}
            >
              Audio brut
            </button>
            <button
              type="button"
              className={audioSide === 'out' ? 'on' : ''}
              onClick={() => setAudioSide('out')}
            >
              Audio studio
            </button>
          </div>

          <button type="button" className="btn primary" onClick={toggle} disabled={!canPlay}>
            {playing ? 'Pauză' : 'Pornește ambele'}
          </button>
        </div>
      </div>

      {!hasRenderedVideo && project?.master?.url && (
        <audio ref={masterAudioRef} src={project.master.url} preload="auto" />
      )}

      <div className="compare-stage">
        <figure className="compare-card">
          <div className={`frame ${audioSide === 'raw' ? 'audio-on' : ''}`}>
            {rawClip?.url ? (
              <SyncedRawVideo
                url={rawClip.url}
                playing={playing}
                muted={audioSide !== 'raw'}
                offsetSec={
                  // same moment of the song as the output: clip time of the hook start
                  rawClip.align
                    ? Math.max(0, hookStart - rawClip.align.start + (rawClip.align.clip_start || 0))
                    : 0
                }
                seekTarget={t}
                seekSeq={seekSeq}
              />
            ) : rawClip?.thumbnail_url ? (
              <img src={rawClip.thumbnail_url} alt={rawClip.name} className="frame-media" />
            ) : (
              <div className="frame-placeholder">
                <span>{rawClip?.name || 'clip brut'}</span>
              </div>
            )}
            <span className={`chip audio-badge ${audioSide === 'raw' ? 'active' : ''}`}>
              {audioSide === 'raw' ? '🔊 Audio live' : '🔇 Mut'}
            </span>
            <div className="cap" style={{ top: 'auto', bottom: '16%', fontWeight: 500, fontSize: 12, opacity: 0.85 }}>
              audio telefon: mulțime + distorsiune
            </div>
            <div className="playbar">
              <div style={{ width: `${progressPct}%`, background: '#9ba1ab' }} />
            </div>
          </div>

          <figcaption className="compare-caption">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span style={{ fontWeight: 600 }}>Clip brut</span>
              {rawCandidates.length > 1 && (
                <select
                  aria-label="Alege clipul brut pentru comparație"
                  className="mini-select"
                  value={rawClip?.id || ''}
                  onChange={(e) => {
                    setRawClipId(e.target.value);
                    setSeekSeq((n) => n + 1);
                  }}
                >
                  {rawCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              {rawClip?.name || 'fără clip'} · audio original
            </div>
          </figcaption>
        </figure>

        <figure className="compare-card">
          <div className={`frame out ${audioSide === 'out' ? 'audio-on' : ''}`}>
            {hasRenderedVideo ? (
              <video
                ref={outVideoRef}
                src={source.videoUrl}
                className="frame-media"
                preload="auto"
                playsInline
                onLoadedMetadata={(e) => {
                  if (!playing && e.currentTarget.currentTime === 0) {
                    e.currentTarget.currentTime = 0.05;
                  }
                }}
                onTimeUpdate={(e) => {
                  const ct = e.currentTarget.currentTime;
                  setT(ct);
                  setBeat(Math.floor(ct / beatDur));
                }}
                onEnded={() => setPlaying(false)}
              />
            ) : cur?.url ? (
              <ShotVideo
                url={cur.url}
                shotIndex={cur.i}
                startAt={cur.clip_start || 0}
                playing={playing}
                seekSeq={seekSeq}
              />
            ) : (
              <div
                className="frame-placeholder"
                style={{ background: cur?.lip ? '#2a1d19' : '#18202c' }}
              >
                <span style={{ color: cur?.lip ? 'var(--accent-text)' : 'var(--broll-text)', marginTop: 110 }}>
                  {cur?.clip_name || 'DropLoop preview'}
                </span>
              </div>
            )}

            {!hasRenderedVideo && <div className={`beat-flash ${playing ? 'on' : ''}`} key={beat} />}
            {!hasRenderedVideo && <div className="cap">{source.text}</div>}
            <span className={`chip audio-badge ${audioSide === 'out' ? 'active' : ''}`}>
              {audioSide === 'out' ? '🔊 Studio master' : '🔇 Mut'}
            </span>
            <span className="chip lang-tag">{source.lang}</span>
            {!hasRenderedVideo && <div className="ai-tag">AI-assisted edit</div>}
            <div className="playbar">
              <div style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <figcaption className="compare-caption">
            <div style={{ fontWeight: 600 }}>DropLoop (9:16)</div>
            <div className="muted" style={{ fontSize: 12 }}>
              {canPlay
                ? `audio de studio · shot ${cur ? cur.i + 1 : 0}/${shots.length} · ${cur?.lip ? 'lip-sync' : 'B-roll'}`
                : 'creează un proiect pentru redare sincronizată'}
            </div>
          </figcaption>
        </figure>
      </div>

      <div className="scrub-row">
        <span className="mono">{fmt(t)}</span>
        <input
          type="range"
          min="0"
          max={total}
          step="0.05"
          value={Math.min(t, total)}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Poziție în previzualizare"
        />
        <span className="mono">{fmt(total)}</span>
      </div>
    </section>
  );
}

function SyncedRawVideo({ url, playing, muted, offsetSec, seekTarget, seekSeq }) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) ref.current.muted = muted;
  }, [muted]);

  // Only seek on explicit user scrub / reset / clip change — NEVER on every 60fps tick!
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const applySeek = () => {
      if (!Number.isFinite(el.duration) || el.duration <= 0) return;
      const target = (offsetSec + seekTarget) % el.duration;
      try {
        el.currentTime = target > 0 ? target : Math.min(0.05, el.duration / 2);
      } catch {
        // ignore seek error before ready
      }
    };
    if (el.readyState >= 1) applySeek();
    else el.addEventListener('loadedmetadata', applySeek, { once: true });
  }, [url, offsetSec, seekSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (playing) el.play().catch(() => {});
    else el.pause();
  }, [playing, url]);

  return <video ref={ref} src={url} className="frame-media" preload="auto" playsInline loop />;
}

function ShotVideo({ url, shotIndex, startAt, playing, seekSeq }) {
  const ref = useRef(null);

  // Persistent <video> element: seeks cleanly when the shot changes without remounting or killing HTTP buffers.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        const target = startAt > 0 ? startAt % el.duration : Math.min(0.05, el.duration / 2);
        if (Math.abs(el.currentTime - target) > 0.35) {
          try {
            el.currentTime = target;
          } catch {
            // ignore
          }
        }
      }
      if (playing) el.play().catch(() => {});
    };
    if (el.readyState >= 1) apply();
    else el.addEventListener('loadedmetadata', apply, { once: true });
  }, [url, shotIndex, startAt, seekSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (playing) el.play().catch(() => {});
    else el.pause();
  }, [playing, url]);

  return <video ref={ref} src={url} className="frame-media" preload="auto" muted playsInline loop />;
}
