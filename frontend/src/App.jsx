import { useMemo, useState } from 'react';
import * as api from './api/client.js';
import Header from './components/Header.jsx';
import UploadZone from './components/UploadZone.jsx';
import HookTimeline from './components/HookTimeline.jsx';
import VideoCompare from './components/VideoCompare.jsx';
import GeneratePanel from './components/GeneratePanel.jsx';
import VariantGrid from './components/VariantGrid.jsx';
import InsightsPanel from './components/InsightsPanel.jsx';

export default function App() {
  const [project, setProject] = useState(null);
  const [progress, setProgress] = useState(null);
  const [hookId, setHookId] = useState('h1');
  const [manualHook, setManualHook] = useState(null);
  const [variants, setVariants] = useState([]);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  async function start(files) {
    const p = api.createProject(files);
    setProject(p);
    setVariants([]);
    setSelectedVariant(null);
    setManualHook(null);
    setHookId('h1');
    setProgress({ done: 0, total: p.clips.length });
    const analyzed = await api.analyze(p, ({ done, total, clips }) => {
      setProgress({ done, total });
      setProject((cur) => ({ ...cur, clips }));
    });
    setProject(analyzed);
    setProgress(null);
    notify('Analiză gata: hook găsit, clipuri aliniate');
  }

  const analysis = project?.analysis;
  const hook = useMemo(() => {
    if (!analysis) return null;
    return manualHook || analysis.hooks.find((h) => h.id === hookId);
  }, [analysis, hookId, manualHook]);
  const plan = useMemo(() => (hook ? api.buildPlan(project, hook) : []), [project, hook]);

  async function generate(opts) {
    setBusy(true);
    const vs = await api.generateVariants(project, opts);
    setVariants(vs);
    setSelectedVariant(vs[0]);
    setBusy(false);
    notify(`${vs.length} variante generate`);
  }

  function addCorrected(v) {
    setVariants((cur) => [...cur, v]);
    setSelectedVariant(v);
    notify(`${v.name} adăugată`);
  }

  const stage = !analysis ? 1 : variants.length === 0 ? 2 : 3;
  const compareSource = selectedVariant
    ? { shots: selectedVariant.shots, text: selectedVariant.text, lang: selectedVariant.lang, label: selectedVariant.name }
    : { shots: plan, text: 'POV: ai prins refrenul ăsta live', lang: 'RO', label: 'Plan curent' };

  return (
    <>
      <Header stage={stage} title={project?.title} onSample={() => start(null)} busy={!!progress} />
      <main className="container">
        <div className="row">
          <UploadZone project={project} progress={progress} onFiles={start} onSample={() => start(null)} />
          <HookTimeline
            analysis={analysis}
            clips={project?.clips || []}
            hook={hook}
            plan={plan}
            onSelectHook={(id) => { setManualHook(null); setHookId(id); setSelectedVariant(null); }}
            onManualHook={(h) => { setManualHook(h); setSelectedVariant(null); }}
          />
        </div>

        {analysis && (
          <div className="row fade-in">
            <VideoCompare project={project} source={compareSource} />
            <GeneratePanel busy={busy} onGenerate={generate} />
          </div>
        )}

        {variants.length > 0 && (
          <VariantGrid variants={variants} selected={selectedVariant} onSelect={setSelectedVariant} />
        )}

        {variants.length > 0 && (
          <InsightsPanel project={project} variants={variants} onCorrected={addCorrected} />
        )}

        {!project && (
          <p className="muted" style={{ textAlign: 'center' }}>
            Prototip cu date false. Apasă „Load sample project” sau trage câteva clipuri video (și un fișier audio) în zona de upload.
          </p>
        )}
      </main>
      {toast && <div className="toast fade-in">{toast}</div>}
    </>
  );
}
