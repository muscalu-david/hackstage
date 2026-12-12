import { fmt } from '../api/client.js';

const ALL_LANGS = ['RO', 'EN', 'ES', 'TR'];

export const DEFAULT_GENERATE_PREFS = {
  count: 5,
  langs: ['RO', 'EN', 'ES'],
  lockHook: false,
  quality: 'preview', // 'preview' (720p) | 'export' (1080p)
};

export default function GeneratePanel({
  busy,
  hasAnalysis = true,
  hook,
  prefs = DEFAULT_GENERATE_PREFS,
  onChangePrefs,
  onGenerate,
}) {
  const { count, langs, lockHook, quality } = { ...DEFAULT_GENERATE_PREFS, ...prefs };

  const patch = (next) => onChangePrefs?.({ count, langs, lockHook, quality, ...next });

  const toggle = (l) => {
    const nextLangs = langs.includes(l)
      ? langs.length > 1
        ? langs.filter((x) => x !== l)
        : langs
      : [...langs, l];
    patch({ langs: nextLangs });
  };

  return (
    <section className="panel" style={{ flex: '1 1 400px' }}>
      <div className="panel-head">
        <h2 className="h2">Generează variante</h2>
        <span className="chip">{quality === 'export' ? '1080×1920' : '720×1280 rapid'}</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="nvar" className="lbl">
          Număr de variante: {count}
        </label>
        <input
          id="nvar"
          type="range"
          min="1"
          max="10"
          value={count}
          onChange={(e) => patch({ count: +e.target.value })}
        />
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Limbi pentru text (doar overlay, fără clonare voce)
        </div>
        <div className="chips">
          {ALL_LANGS.map((l) => (
            <button
              key={l}
              type="button"
              className={`chip ${langs.includes(l) ? 'on' : ''}`}
              onClick={() => toggle(l)}
              aria-pressed={langs.includes(l)}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Hook & calitate
        </div>
        <div className="chips">
          <button
            type="button"
            className={`chip ${!lockHook ? 'on' : ''}`}
            onClick={() => patch({ lockHook: false })}
          >
            Toate hook-urile (#1–#3)
          </button>
          {hook && (
            <button
              type="button"
              className={`chip ${lockHook ? 'on' : ''}`}
              onClick={() => patch({ lockHook: true })}
            >
              Doar hook curent ({fmt(hook.start)}–{fmt(hook.end)})
            </button>
          )}
        </div>
        <div className="chips" style={{ marginTop: 8 }}>
          <button
            type="button"
            className={`chip ${quality === 'preview' ? 'on' : ''}`}
            onClick={() => patch({ quality: 'preview' })}
          >
            Preview rapid (720p)
          </button>
          <button
            type="button"
            className={`chip ${quality === 'export' ? 'on' : ''}`}
            onClick={() => patch({ quality: 'export' })}
          >
            Export final (1080p)
          </button>
        </div>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Ce variază (A/B testing creativ)
        </div>
        <div className="chips">
          <span className="chip">{lockHook ? 'Hook fixat' : 'Hook #1–#3'}</span>
          <span className="chip">Primul shot</span>
          <span className="chip">Ritm tăieturi</span>
          <span className="chip">Text localizat</span>
        </div>
      </div>

      <div className="muted" style={{ fontSize: 13 }}>
        {hasAnalysis
          ? 'Footage real al artistului + audio de studio + etichetă „AI-assisted edit”.'
          : 'Nu ai încă un proiect analizat — poți explora parametrii sau genera direct pe proiectul demo.'}
      </div>

      <button
        type="button"
        className="btn primary"
        style={{ marginTop: 'auto' }}
        disabled={busy}
        onClick={() =>
          onGenerate({
            count,
            langs,
            quality,
            hookOverride: lockHook ? hook : null,
          })
        }
      >
        {busy ? (
          <>
            <span className="spin" /> &nbsp;Se randează…
          </>
        ) : hasAnalysis ? (
          `Generează ${count} ${count === 1 ? 'variantă' : 'variante'}`
        ) : (
          `Încarcă demo & generează ${count} ${count === 1 ? 'variantă' : 'variante'}`
        )}
      </button>
    </section>
  );
}
