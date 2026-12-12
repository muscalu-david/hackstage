import { useEffect, useRef, useState } from 'react';
import { BEAT } from '../api/client.js';

// Player simulat: avansează pe planul de montaj, cu flash pe fiecare beat.
// Dacă ai încărcat clipuri reale, arată clipul shot-ului curent.
export default function VideoCompare({ project, source }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(0);
  const raf = useRef(0);
  const t0 = useRef(0);

  const shots = source.shots;
  const hookStart = shots[0]?.start ?? 0;
  const total = shots.length ? shots[shots.length - 1].end - hookStart : 16;

  useEffect(() => { setT(0); setPlaying(false); }, [source.label, hookStart]);

  useEffect(() => {
    if (!playing) return;
    t0.current = performance.now() - t * 1000;
    const tick = (now) => {
      const nt = (now - t0.current) / 1000;
      if (nt >= total) { setT(total); setPlaying(false); return; }
      setT(nt);
      setBeat(Math.floor(nt / BEAT));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = shots.find((s) => s.start - hookStart <= t && s.end - hookStart > t) || shots[0];
  const rawClip = project.clips.find((c) => c.lip) || project.clips[0];

  const toggle = () => {
    if (!playing && t >= total) setT(0);
    setPlaying(!playing);
  };

  return (
    <section className="panel" style={{ flex: '1 1 620px' }}>
      <div className="panel-head">
        <h2 className="h2">Înainte / după</h2>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span className="muted">{source.label}</span>
          <button className="btn primary" onClick={toggle}>{playing ? 'Pauză' : 'Pornește ambele'}</button>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, justifyContent: 'center' }}>
        <figure style={{ margin: 0, width: 240 }}>
          <div className="frame">
            {rawClip?.url && <RawVideo url={rawClip.url} playing={playing} />}
            <div className="cap" style={{ top: 'auto', bottom: '18%', fontWeight: 500, fontSize: 13, opacity: 0.8 }}>
              audio: mulțimea țipă, vocea abia se aude
            </div>
            <div className="playbar"><div style={{ width: `${(t / total) * 100}%`, background: '#9ba1ab' }} /></div>
          </div>
          <figcaption style={{ marginTop: 10 }}>
            <div style={{ fontWeight: 600 }}>Clip brut</div>
            <div className="muted">{rawClip?.name} · audio live</div>
          </figcaption>
        </figure>

        <figure style={{ margin: 0, width: 240 }}>
          <div className="frame out">
            {cur?.url ? (
              <ShotVideo key={cur.i} url={cur.url} playing={playing} />
            ) : (
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: cur?.lip ? '#2a1d19' : '#18202c' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: cur?.lip ? 'var(--accent-text)' : 'var(--broll-text)', marginTop: 120 }}>
                  {cur?.clipName}
                </span>
              </div>
            )}
            <div className={`beat-flash ${playing ? 'on' : ''}`} key={beat} />
            <div className="cap">{source.text}</div>
            <span className="chip lang-tag">{source.lang}</span>
            <div className="ai-tag">AI-assisted edit</div>
            <div className="playbar"><div style={{ width: `${(t / total) * 100}%` }} /></div>
          </div>
          <figcaption style={{ marginTop: 10 }}>
            <div style={{ fontWeight: 600 }}>DropLoop</div>
            <div className="muted">
              audio de studio · shot {cur ? cur.i + 1 : 0}/{shots.length} · {cur?.lip ? 'lip-sync' : 'B-roll'}
            </div>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

function RawVideo({ url, playing }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    if (playing) ref.current.play().catch(() => {});
    else ref.current.pause();
  }, [playing]);
  return <video ref={ref} src={url} playsInline />;
}

function ShotVideo({ url, playing }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && playing) ref.current.play().catch(() => {});
  }, [playing]);
  return <video ref={ref} src={url} muted playsInline />;
}
