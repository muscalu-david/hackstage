import { useEffect, useMemo, useRef, useState } from 'react';
import * as api from './api/client.js';
import {
  clearArchiveCache,
  deleteSavedProject,
  listSavedProjects,
  loadArchiveCache,
  loadSavedProject,
  rehydrateMediaUrls,
  saveArchiveCache,
  saveProjectToHistory,
} from './api/cache.js';
import Header, { STEPS } from './components/Header.jsx';
import UploadZone from './components/UploadZone.jsx';
import HookTimeline from './components/HookTimeline.jsx';
import VideoCompare from './components/VideoCompare.jsx';
import GeneratePanel from './components/GeneratePanel.jsx';
import VariantGrid from './components/VariantGrid.jsx';
import InsightsPanel from './components/InsightsPanel.jsx';
import ProjectArchiveModal from './components/ProjectArchiveModal.jsx';

const isAudioFile = (f) =>
  /\.(wav|mp3|mpeg|mpga|flac|m4a|aac|ogg|opus|aif|aiff)$/i.test(f?.name || '') ||
  Boolean(f?.type?.startsWith('audio/'));

const isVideoFile = (f) =>
  !isAudioFile(f) &&
  (/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f?.name || '') || Boolean(f?.type?.startsWith('video/')));

function mergeClips(existing, incoming) {
  const byKey = new Map();
  for (const f of existing) byKey.set(`${f.name}:${f.size}`, f);
  for (const f of incoming) byKey.set(`${f.name}:${f.size}`, f);
  return Array.from(byKey.values());
}

function makeArchiveKey() {
  return `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
  const [activeStep, setActiveStep] = useState(1); // 1 | 2 | 3 | 4 | 'all'
  const [archiveKey, setArchiveKey] = useState(null);
  const [savedProjects, setSavedProjects] = useState([]);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const [project, setProject] = useState(null);
  const [stagedMaster, setStagedMaster] = useState(null);
  const [stagedClips, setStagedClips] = useState([]);
  const [hasDirtyStaged, setHasDirtyStaged] = useState(false);
  const [progress, setProgress] = useState(null);
  const [hookId, setHookId] = useState('h1');
  const [manualHook, setManualHook] = useState(null);
  const [variants, setVariants] = useState([]);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [busy, setBusy] = useState(false);
  const [insightsDone, setInsightsDone] = useState(false);
  const [apiMode, setApiMode] = useState(null); // 'live' | 'mock' | null
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [activeShotIdx, setActiveShotIdx] = useState(-1);
  const [jumpToShot, setJumpToShot] = useState(null);

  const toastTimer = useRef(null);
  const abortRef = useRef(null);
  const hydratedRef = useRef(false);

  const notify = (msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  };

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  // Restore saved projects list + active workspace on page load
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      const [cached, history] = await Promise.all([loadArchiveCache(), listSavedProjects()]);
      if (cancelled) return;
      setSavedProjects(history);
      hydratedRef.current = true;
      if (!cached) return;

      const key = cached.archiveKey || makeArchiveKey();
      setArchiveKey(key);

      const masterFile = cached.masterFile || null;
      const clipFiles = Array.isArray(cached.clipFiles) ? cached.clipFiles : [];
      if (masterFile) setStagedMaster(masterFile);
      if (clipFiles.length) setStagedClips(clipFiles);

      // Prefer restoring Live API project directly from backend disk cache (project.json + /files/...)
      if (cached.liveProjectId) {
        try {
          const liveProj = await api.getProject(cached.liveProjectId);
          if (cancelled) return;
          setApiMode('live');
          setProject(liveProj);
          setHookId(liveProj.analysis?.hooks?.[0]?.id || 'h1');
          if (liveProj.variants?.length) {
            setVariants(liveProj.variants);
            setSelectedVariant(liveProj.variants[0]);
          }
          notify('Proiect restaurat din cache');
          return;
        } catch {
          // Backend offline or project removed — fall back to IndexedDB snapshot below
        }
      }

      if (cached.project) {
        const rehydrated = rehydrateMediaUrls(cached.project, cached.variants, masterFile, clipFiles);
        if (cancelled) return;
        setApiMode(cached.apiMode || 'mock');
        setProject(rehydrated.project);
        setHookId(rehydrated.project?.analysis?.hooks?.[0]?.id || 'h1');
        if (rehydrated.variants.length) {
          setVariants(rehydrated.variants);
          setSelectedVariant(rehydrated.variants[0]);
        }
        notify('Arhivă restaurată din cache');
      } else if (masterFile || clipFiles.length) {
        notify(`Restaurate din cache: ${clipFiles.length} clipuri${masterFile ? ' + 1 master' : ''}`);
      }
    }
    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-persist active workspace + upsert into multi-project archive history
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (!project && !stagedMaster && stagedClips.length === 0) return;

    const key = archiveKey || (apiMode === 'live' && project?.id ? `live_${project.id}` : makeArchiveKey());
    if (key !== archiveKey) {
      setArchiveKey(key);
      return;
    }

    const payload = {
      archiveKey: key,
      liveProjectId: apiMode === 'live' && project?.id ? project.id : null,
      apiMode,
      masterFile: stagedMaster,
      clipFiles: stagedClips,
      project,
      variants,
    };

    saveArchiveCache(payload);
    saveProjectToHistory(payload).then((summary) => {
      if (!summary) return;
      setSavedProjects((cur) => {
        const rest = cur.filter((item) => item.archiveKey !== summary.archiveKey);
        return [summary, ...rest].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      });
    });
  }, [archiveKey, project, variants, stagedMaster, stagedClips, apiMode]);

  async function runPipeline(files, { freshArchiveKey = false } = {}) {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (freshArchiveKey) setArchiveKey(makeArchiveKey());

    setError(null);
    setVariants([]);
    setSelectedVariant(null);
    setManualHook(null);
    setInsightsDone(false);
    setActiveShotIdx(-1);

    try {
      setProgress({ stage: 'Se încarcă fișierele…', done: 0, total: files?.length || 0 });
      const created = await api.createProject(files);
      const mode = api.getApiMode();
      setApiMode(mode);
      if (mode === 'live' && created.id) {
        setArchiveKey(`live_${created.id}`);
      } else if (!archiveKey || freshArchiveKey) {
        setArchiveKey(makeArchiveKey());
      }
      setProject(created);
      setHasDirtyStaged(false);
      setProgress({
        stage: created.job?.stage || 'Ingest + aliniere',
        done: created.job?.done || 0,
        total: created.clips.length,
      });

      const analyzed = await api.analyzeProject(
        created,
        (updated) => {
          setProject(updated);
          setProgress({
            stage: updated.job?.stage || 'Ingest + aliniere',
            done: updated.job?.done ?? 0,
            total: updated.job?.total || updated.clips.length,
          });
        },
        controller.signal
      );

      setApiMode(api.getApiMode());
      setProject(analyzed);
      setHookId(analyzed.analysis?.hooks?.[0]?.id || 'h1');
      if (analyzed.variants?.length) {
        setVariants(analyzed.variants);
        setSelectedVariant(analyzed.variants[0]);
      }
      setProgress(null);
      notify('Analiză gata — proiectul a fost salvat în arhivă');
      return analyzed;
    } catch (err) {
      if (err.name === 'AbortError') return null;
      setProgress(null);
      setError(err.message || 'Eroare la încărcarea sau analiza proiectului.');
      return null;
    }
  }

  // Incremental file upload: keeps previously added videos & master in cache instead of discarding them.
  async function handleAddFiles(files) {
    setError(null);
    const audioFiles = files.filter(isAudioFile);
    const videoFiles = files.filter(isVideoFile);

    if (!audioFiles.length && !videoFiles.length) {
      setError('Fișierele selectate nu sunt audio sau video suportate.');
      return;
    }

    if (!archiveKey) setArchiveKey(makeArchiveKey());

    const nextMaster = audioFiles[0] || stagedMaster;
    const nextClips = videoFiles.length ? mergeClips(stagedClips, videoFiles) : stagedClips;

    setStagedMaster(nextMaster);
    setStagedClips(nextClips);

    if (!nextMaster) {
      setHasDirtyStaged(true);
      notify(`${nextClips.length} ${nextClips.length === 1 ? 'clip salvat' : 'clipuri salvate'} în cache — adaugă masterul audio`);
      return;
    }
    if (nextClips.length === 0) {
      setHasDirtyStaged(true);
      notify(`Master „${nextMaster.name}” salvat în cache — adaugă clipuri video`);
      return;
    }

    if (!project?.analysis) {
      await runPipeline([nextMaster, ...nextClips]);
    } else {
      setHasDirtyStaged(true);
      notify(`${nextClips.length} clipuri în cache — apasă „Re-analizează” pentru actualizare`);
    }
  }

  async function handleSample() {
    setStagedMaster(null);
    setStagedClips([]);
    setHasDirtyStaged(false);
    // Mint a new archiveKey so loading the sample never overwrites an older user project!
    return runPipeline(null, { freshArchiveKey: true });
  }

  function handleRemoveStagedClip(fileToRemove) {
    setStagedClips((cur) => cur.filter((f) => !(f.name === fileToRemove.name && f.size === fileToRemove.size)));
    setHasDirtyStaged(true);
  }

  async function handleClearArchive() {
    if (abortRef.current) abortRef.current.abort();
    setProgress(null);
    setProject(null);
    setStagedMaster(null);
    setStagedClips([]);
    setHasDirtyStaged(false);
    setVariants([]);
    setSelectedVariant(null);
    setManualHook(null);
    setInsightsDone(false);
    setArchiveKey(null);
    setError(null);
    await clearArchiveCache();
    notify('Spațiul activ a fost golit (proiectele salvate rămân în Arhivă)');
  }

  async function handleSaveCurrentExplicit() {
    if (!project && !stagedMaster && stagedClips.length === 0) return;
    const key = archiveKey || makeArchiveKey();
    setArchiveKey(key);
    const summary = await saveProjectToHistory({
      archiveKey: key,
      liveProjectId: apiMode === 'live' && project?.id ? project.id : null,
      apiMode,
      masterFile: stagedMaster,
      clipFiles: stagedClips,
      project,
      variants,
    });
    if (summary) {
      setSavedProjects((cur) => {
        const rest = cur.filter((item) => item.archiveKey !== summary.archiveKey);
        return [summary, ...rest].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      });
      notify(`Proiectul „${summary.title}” a fost salvat în arhivă`);
    }
  }

  async function handleNewProject() {
    if (project || stagedMaster || stagedClips.length > 0) {
      await handleSaveCurrentExplicit();
    }
    if (abortRef.current) abortRef.current.abort();
    setProgress(null);
    setProject(null);
    setStagedMaster(null);
    setStagedClips([]);
    setHasDirtyStaged(false);
    setVariants([]);
    setSelectedVariant(null);
    setManualHook(null);
    setInsightsDone(false);
    setArchiveKey(null);
    setError(null);
    await clearArchiveCache();
    setArchiveOpen(false);
    setActiveStep(1);
    notify('Proiect nou pregătit — cel anterior a rămas salvat în Arhivă');
  }

  async function handleOpenSavedProject(key) {
    const rec = await loadSavedProject(key);
    if (!rec) {
      notify('Proiectul nu a mai fost găsit în cache.');
      return;
    }
    if (abortRef.current) abortRef.current.abort();
    setProgress(null);
    setError(null);
    setManualHook(null);
    setHasDirtyStaged(false);
    setInsightsDone(false);
    setActiveShotIdx(-1);

    const masterFile = rec.masterFile || null;
    const clipFiles = Array.isArray(rec.clipFiles) ? rec.clipFiles : [];
    setStagedMaster(masterFile);
    setStagedClips(clipFiles);
    setArchiveKey(rec.archiveKey);

    // If it was a Live API project, try loading fresh state from FastAPI first
    if (rec.liveProjectId) {
      try {
        const liveProj = await api.getProject(rec.liveProjectId);
        setApiMode('live');
        setProject(liveProj);
        setHookId(liveProj.analysis?.hooks?.[0]?.id || 'h1');
        setVariants(liveProj.variants || []);
        setSelectedVariant(liveProj.variants?.[0] || null);
        setArchiveOpen(false);
        notify(`Proiectul „${liveProj.title}” a fost deschis`);
        return;
      } catch {
        // Backend offline — fall back to locally archived snapshot
      }
    }

    const rehydrated = rehydrateMediaUrls(rec.project, rec.variants, masterFile, clipFiles);
    setApiMode(rec.apiMode || 'mock');
    setProject(rehydrated.project);
    setHookId(rehydrated.project?.analysis?.hooks?.[0]?.id || 'h1');
    setVariants(rehydrated.variants);
    setSelectedVariant(rehydrated.variants[0] || null);
    setArchiveOpen(false);
    notify(`Proiectul „${rec.title}” a fost deschis din arhivă`);
  }

  async function handleDeleteSavedProject(key) {
    await deleteSavedProject(key);
    setSavedProjects((cur) => cur.filter((p) => p.archiveKey !== key));
    if (key === archiveKey) {
      setArchiveKey(null);
    }
    notify('Proiect șters din arhivă');
  }

  const analysis = project?.analysis;
  const hook = useMemo(() => {
    if (!analysis) return null;
    return manualHook || analysis.hooks.find((h) => h.id === hookId) || analysis.hooks[0] || null;
  }, [analysis, hookId, manualHook]);

  const plan = useMemo(() => (hook ? api.buildLocalPlan(project, hook) : []), [project, hook]);

  async function generate(opts) {
    setError(null);
    setBusy(true);
    try {
      let targetProject = project;
      if (!targetProject?.analysis) {
        if (stagedMaster && stagedClips.length > 0) {
          targetProject = await runPipeline([stagedMaster, ...stagedClips]);
        } else {
          targetProject = await handleSample();
        }
        if (!targetProject?.analysis) return;
      }
      const vs = await api.generateVariants(targetProject, opts);
      setApiMode(api.getApiMode());
      setVariants(vs);
      setSelectedVariant(vs[0] || null);
      notify(`${vs.length} ${vs.length === 1 ? 'variantă generată' : 'variante generate'}`);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError(err.message || 'Eroare la generarea variantelor.');
      }
    } finally {
      setBusy(false);
    }
  }

  function addCorrected(v) {
    setVariants((cur) => [...cur, v]);
    setSelectedVariant(v);
    notify(`${v.name} adăugată`);
  }

  const completed = {
    1: Boolean(project || stagedMaster || stagedClips.length > 0),
    2: Boolean(analysis),
    3: variants.length > 0,
    4: insightsDone,
  };

  const compareSource = selectedVariant
    ? {
        shots: selectedVariant.shots,
        text: selectedVariant.text,
        lang: selectedVariant.lang,
        label: selectedVariant.name,
        videoUrl: selectedVariant.video_url || null,
        hookStart: selectedVariant.hook?.start ?? hook?.start ?? 0,
      }
    : {
        shots: plan,
        text: 'POV: ai prins refrenul ăsta live',
        lang: 'RO',
        label: hook
          ? `Plan curent · ${hook.id === 'manual' ? 'Manual' : `Hook #${(analysis?.hooks.indexOf(hook) ?? 0) + 1}`}`
          : 'Previzualizare',
        videoUrl: null,
        hookStart: hook?.start ?? 0,
      };

  const showAll = activeStep === 'all';
  const showStep = (n) => showAll || activeStep === n;

  const prevStep = typeof activeStep === 'number' && activeStep > 1 ? STEPS[activeStep - 2] : null;
  const nextStep = typeof activeStep === 'number' && activeStep < STEPS.length ? STEPS[activeStep] : null;

  const uploadZoneProps = {
    project,
    stagedMaster,
    stagedClips,
    hasDirtyStaged,
    progress,
    onFiles: handleAddFiles,
    onAnalyzeStaged: () => stagedMaster && stagedClips.length > 0 && runPipeline([stagedMaster, ...stagedClips]),
    onRemoveStagedClip: handleRemoveStagedClip,
    onClearArchive: handleClearArchive,
    onSample: handleSample,
  };

  return (
    <>
      <Header
        activeStep={activeStep}
        completed={completed}
        title={project?.title || stagedMaster?.name}
        mode={apiMode}
        savedCount={savedProjects.length}
        onSelectStep={(step) => {
          setActiveStep(step);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenArchive={() => setArchiveOpen(true)}
        onSample={handleSample}
        busy={!!progress || busy}
      />

      <main className="container">
        {error && (
          <div className="alert-err fade-in" role="alert">
            <span>{error}</span>
            <button type="button" className="btn small" onClick={() => setError(null)}>
              Închide
            </button>
          </div>
        )}

        {showAll ? (
          <>
            <div className="row">
              <UploadZone {...uploadZoneProps} />
              <HookTimeline
                analysis={analysis}
                masterUrl={project?.master?.url}
                clips={project?.clips || []}
                hook={hook}
                plan={selectedVariant ? selectedVariant.shots : plan}
                activeShotIdx={activeShotIdx}
                onSelectHook={(id) => {
                  setManualHook(null);
                  setHookId(id);
                  setSelectedVariant(null);
                }}
                onManualHook={(h) => {
                  setManualHook(h);
                  setSelectedVariant(null);
                }}
                onSelectShot={(idx) => setJumpToShot({ idx, nonce: Date.now() })}
                onSample={handleSample}
              />
            </div>

            <div className="row fade-in">
              <VideoCompare
                project={project}
                source={compareSource}
                jumpToShot={jumpToShot}
                onActiveShotChange={setActiveShotIdx}
              />
              <GeneratePanel busy={busy} hasAnalysis={Boolean(analysis)} hook={hook} onGenerate={generate} />
            </div>

            <VariantGrid
              variants={variants}
              selected={selectedVariant}
              onSelect={(v) => {
                setSelectedVariant(v);
                document.querySelector('#section-compare')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
              onNotify={notify}
            />

            <InsightsPanel
              project={project}
              variants={variants}
              mode={apiMode}
              onCorrected={addCorrected}
              onInsightsDone={() => setInsightsDone(true)}
            />
          </>
        ) : (
          <>
            {showStep(1) && (
              <div className="row fade-in">
                <UploadZone {...uploadZoneProps} />
                <HookTimeline
                  analysis={analysis}
                  masterUrl={project?.master?.url}
                  clips={project?.clips || []}
                  hook={hook}
                  plan={selectedVariant ? selectedVariant.shots : plan}
                  activeShotIdx={activeShotIdx}
                  onSelectHook={(id) => {
                    setManualHook(null);
                    setHookId(id);
                    setSelectedVariant(null);
                  }}
                  onManualHook={(h) => {
                    setManualHook(h);
                    setSelectedVariant(null);
                  }}
                  onSelectShot={(idx) => {
                    setJumpToShot({ idx, nonce: Date.now() });
                    setActiveStep(2);
                  }}
                  onSample={handleSample}
                />
              </div>
            )}

            {showStep(2) && (
              <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                <HookTimeline
                  analysis={analysis}
                  masterUrl={project?.master?.url}
                  clips={project?.clips || []}
                  hook={hook}
                  plan={selectedVariant ? selectedVariant.shots : plan}
                  activeShotIdx={activeShotIdx}
                  onSelectHook={(id) => {
                    setManualHook(null);
                    setHookId(id);
                    setSelectedVariant(null);
                  }}
                  onManualHook={(h) => {
                    setManualHook(h);
                    setSelectedVariant(null);
                  }}
                  onSelectShot={(idx) => setJumpToShot({ idx, nonce: Date.now() })}
                  onSample={handleSample}
                  onGoArchive={() => setActiveStep(1)}
                />
                <VideoCompare
                  project={project}
                  source={compareSource}
                  jumpToShot={jumpToShot}
                  onActiveShotChange={setActiveShotIdx}
                />
              </div>
            )}

            {showStep(3) && (
              <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                <div className="row">
                  <GeneratePanel busy={busy} hasAnalysis={Boolean(analysis)} hook={hook} onGenerate={generate} />
                  <VideoCompare
                    project={project}
                    source={compareSource}
                    jumpToShot={jumpToShot}
                    onActiveShotChange={setActiveShotIdx}
                  />
                </div>
                <VariantGrid
                  variants={variants}
                  selected={selectedVariant}
                  onSelect={(v) => {
                    setSelectedVariant(v);
                    document.querySelector('#section-compare')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                  onNotify={notify}
                />
              </div>
            )}

            {showStep(4) && (
              <div className="fade-in">
                <InsightsPanel
                  project={project}
                  variants={variants}
                  mode={apiMode}
                  onCorrected={(v) => {
                    addCorrected(v);
                  }}
                  onInsightsDone={() => setInsightsDone(true)}
                />
              </div>
            )}

            <nav className="step-nav" aria-label="Navigare între pași">
              <div>
                {prevStep && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      setActiveStep(prevStep.n);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    ← {prevStep.n}. {prevStep.label}
                  </button>
                )}
              </div>

              <span className="muted" style={{ fontSize: 12 }}>
                Pasul {activeStep} din {STEPS.length} · poți sări liber între pași
              </span>

              <div>
                {nextStep && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      setActiveStep(nextStep.n);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    {completed[activeStep] ? 'Continuă la' : 'Sari la'} {nextStep.n}. {nextStep.label} →
                  </button>
                )}
              </div>
            </nav>
          </>
        )}
      </main>

      <ProjectArchiveModal
        open={archiveOpen}
        projects={savedProjects}
        activeKey={archiveKey}
        canSaveCurrent={Boolean(project || stagedMaster || stagedClips.length > 0)}
        busy={!!progress || busy}
        onClose={() => setArchiveOpen(false)}
        onOpenProject={handleOpenSavedProject}
        onSaveCurrent={handleSaveCurrentExplicit}
        onNewProject={handleNewProject}
        onDeleteProject={handleDeleteSavedProject}
      />

      {toast && (
        <div className="toast fade-in" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
