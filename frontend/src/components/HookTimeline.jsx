import { BAR, fmt } from '../api/client.js';

export default function HookTimeline({ analysis, clips, hook, plan, onSelectHook, onManualHook }) {
  if (!analysis) {
    return (
      <section className="panel" style={{ flex: '999 1 640px', justifyContent: 'center', alignItems: 'center', minHeight: 320 }}>
        <h2 className="h2">Analiza piesei</h2>
        <p className="muted" style={{ margin: 0 }}>Apare după ce încarci masterul și clipurile.</p>
      </section>
    );
  }

  const { duration, peaks, hooks } = analysis;
  const pct = (t) => (t / duration) * 100;
  const isIn = (t) => hook && t >= hook.start && t < hook.end;

  // Click pe forma de undă: mută hook-ul manual (8 măsuri, aliniat la măsură).
  const onWaveClick = (e) => {
    if (e.target.closest('.hook')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * duration;
    const start = Math.max(0, Math.min(duration - 8 * BAR, Math.round(t / BAR) * BAR));
    onManualHook({ id: 'manual', start, end: start + 8 * BAR, score: null, reason: 'Ales manual pe timeline.' });
  };

  const aligned = clips.filter((c) => c.align);
  const shown = hook?.id === 'manual' ? [...hooks, hook] : hooks;

  return (
    <section className="panel fade-in" style={{ flex: '999 1 640px', gap: 20 }}>
      <div className="panel-head">
        <h2 className="h2">Analiza piesei</h2>
        <div className="chips">
          <span className="chip"><i style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }} />Lip-sync</span>
          <span className="chip"><i style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--broll)' }} />B-roll</span>
        </div>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>Master · hook-uri candidate (click pe undă = mută hook-ul)</div>
        <div className="wave" onClick={onWaveClick}>
          {shown.map((h, i) => (
            <button
              key={h.id}
              className={`hook ${hook?.id === h.id ? 'sel' : ''}`}
              style={{ left: `${pct(h.start)}%`, width: `${pct(h.end - h.start)}%`, padding: 0 }}
              onClick={() => h.id !== 'manual' && onSelectHook(h.id)}
              aria-label={h.id === 'manual' ? 'Hook manual' : `Hook ${i + 1}`}
            >
              <span>{h.id === 'manual' ? 'manual' : `#${i + 1} · ${h.score.toFixed(2)}`}</span>
            </button>
          ))}
          <div className="wave-bars">
            {peaks.map((p, i) => {
              const t = (i / peaks.length) * duration;
              return <div key={i} style={{ height: Math.max(6, p * 80), background: isIn(t) ? 'var(--accent)' : '#3a3f48' }} />;
            })}
          </div>
        </div>
        <div className="ticks"><span>0:00</span><span>1:00</span><span>2:00</span><span>3:00</span><span>{fmt(duration)}</span></div>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>Clipuri aliniate pe master</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {aligned.map((c) => (
            <div key={c.id} className="lane">
              <span className="lane-name" title={c.name}>{c.name}</span>
              <div className="lane-track">
                <div style={{ left: `${pct(c.align.start)}%`, width: `${pct(c.align.end - c.align.start)}%`, background: c.lip ? 'var(--accent)' : 'var(--broll)' }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {hook && (
        <div className="box" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
            <div>
              <span className="lbl">Hook ales</span>
              <span style={{ fontWeight: 600, marginLeft: 8 }}>{fmt(hook.start)} – {fmt(hook.end)} · 8 măsuri</span>
            </div>
            {hook.id === 'manual' && <button className="btn small" onClick={() => onSelectHook('h1')}>Înapoi la #1</button>}
          </div>
          <div style={{ color: 'var(--text-2)', fontStyle: 'italic' }}>„{analysis.lyrics}”</div>
          <div className="muted">Claude: {hook.reason}</div>
          <div className="lbl">Plan de montaj · {plan.length} shot-uri pe 2 beat-uri</div>
          <div className="shots">
            {plan.map((s) => (
              <div key={s.i} className="shot" title={`${s.clipName} · ${fmt(s.start)}`} style={{ background: s.lip ? 'var(--accent)' : 'var(--broll)' }}>
                {s.clipName.replace(/\.(mov|mp4)$/i, '').slice(-4)}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
