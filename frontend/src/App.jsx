import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from './api/client.js';
import {
  clearArchiveCache,
  deleteSavedProject,
  listSavedProjects,
  loadArchiveCache,
  loadSavedProject,
  mergeProjectSummaries,
  rehydrateMediaUrls,
  renameSavedProject,
  saveArchiveCache,
  saveProjectToHistory,
} from './api/cache.js';
import Header, { STEPS } from './components/Header.jsx';
import UploadZone from './components/UploadZone.jsx';
import HookTimeline from './components/HookTimeline.jsx';
import VideoCompare from './components/VideoCompare.jsx';
import GeneratePanel, { DEFAULT_GENERATE_PREFS } from './components/GeneratePanel.jsx';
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

/**
 * Ensures we have real File objects for the master audio and all video clips
 * (pulling any missing ones from /files/... when available).
 */
async function collectAllProjectMediaFiles(proj, currentMaster, currentClips) {
  let masterFile = currentMaster || null;
  if (!masterFile && proj?.master?.url) {
    masterFile = await api.fetchMediaAsFile(proj.master.url, proj.master.name || 'master.wav');
  }

  const clipList = [...(currentClips || [])];
  const existingNames = new Set(clipList.map((f) => f.name));
  const missingServerClips = (proj?.clips || []).filter((c) => c.url && !existingNames.has(c.name));

  if (missingServerClips.length > 0) {
    const fetched = await Promise.all(
      missingServerClips.map((c) => api.fetchMediaAsFile(c.url, c.name))
    );
    for (const f of fetched) {
      if (f) clipList.push(f);
    }
  }

  return { masterFile, clipFiles: clipList };
}

export default function App() {
  const [activeStep, setActiveStep] = useState(1); // 1 | 2 | 3 | 4 | 'all'
  const [archiveKey, setArchiveKey] = useState(null);
  const [isSampleProject, setIsSampleProject] = useState(false);
  const [projectTitle, setProjectTitle] = useState('');
  const [savedProjects, setSavedProjects] = useState([]);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const [project, setProject] = useState(null);
  const [stagedMaster, setStagedMaster] = useState(null);
  const [stagedClips, setStagedClips] = useState([]);
  const [hasDirtyStaged, setHasDirtyStaged] = useState(false);
  const [progress, setProgress] = useState(null);
  const [hookId, setHookId] = useState('h1');
  const [manualHook, setManualHook] = useState(null);
  const [variants, setVariants] = useState([]);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [generatePrefs, setGeneratePrefs] = useState(DEFAULT_GENERATE_PREFS);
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
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  };

  const refreshSavedProjects = useCallback(async () => {
    const [localList, serverList] = await Promise.all([listSavedProjects(), api.listProjects()]);
    const merged = mergeProjectSummaries(localList, serverList);
    setSavedProjects(merged);
    return merged;
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const applyRestoredState = useCallback((rec, liveProj = null, overrideMedia = null) => {
    const masterFile = overrideMedia ? overrideMedia.masterFile : rec?.masterFile || null;
    const clipFiles = overrideMedia
      ? overrideMedia.clipFiles
      : Array.isArray(rec?.clipFiles)
        ? rec.clipFiles
        : [];

    setStagedMaster(masterFile);
    setStagedClips(clipFiles);
    setHasDirtyStaged(false);
    setIsSampleProject(Boolean(rec?.isSample));
    setInsightsDone(Boolean(rec?.insightsDone));
    setGeneratePrefs({ ...DEFAULT_GENERATE_PREFS, ...(rec?.generatePrefs || {}) });

    if (liveProj) {
      const rehydratedLive = rehydrateMediaUrls(liveProj, liveProj.variants || [], masterFile, clipFiles);
      setApiMode('live');
      setProject(rehydratedLive.project);
      setProjectTitle(liveProj.title || rec?.title || liveProj.master?.name || '');
      const restoredHookId = rec?.hookId || liveProj.analysis?.hooks?.[0]?.id || 'h1';
      setHookId(restoredHookId);
      setManualHook(rec?.manualHook || null);
      const nextVariants = rehydratedLive.variants;
      setVariants(nextVariants);
      const picked =
        (rec?.selectedVariantId && nextVariants.find((v) => v.id === rec.selectedVariantId)) ||
        nextVariants[0] ||
        null;
      setSelectedVariant(picked);
      return;
    }

    const rehydrated = rehydrateMediaUrls(rec?.project || null, rec?.variants || [], masterFile, clipFiles);
    setApiMode(rec?.apiMode || (rehydrated.project ? 'mock' : null));
    setProject(rehydrated.project);
    setProjectTitle(rec?.title || rehydrated.project?.title || masterFile?.name?.replace(/\.[^.]+$/, '') || '');
    setHookId(rec?.hookId || rehydrated.project?.analysis?.hooks?.[0]?.id || 'h1');
    setManualHook(rec?.manualHook || null);
    setVariants(rehydrated.variants);
    const picked =
      (rec?.selectedVariantId && rehydrated.variants.find((v) => v.id === rec.selectedVariantId)) ||
      rehydrated.variants[0] ||
      null;
    setSelectedVariant(picked);
  }, []);

  // Restore saved projects list + active workspace draft on startup
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      const [cached, history] = await Promise.all([loadArchiveCache(), refreshSavedProjects()]);
      if (cancelled) return;
      hydratedRef.current = true;

      if (!cached) return;

      const key = cached.archiveKey || (cached.liveProjectId ? `live_${cached.liveProjectId}` : makeArchiveKey());
      setArchiveKey(key);
      if (cached.activeStep) setActiveStep(cached.activeStep);
      const isAlreadySaved = history.some((p) => p.archiveKey === key);
      setHasUnsaved(!isAlreadySaved);

      if (cached.liveProjectId) {
        try {
          const liveProj = await api.getProject(cached.liveProjectId);
          if (cancelled) return;
          const media = await collectAllProjectMediaFiles(liveProj, cached.masterFile, cached.clipFiles);
          if (cancelled) return;
          applyRestoredState(cached, liveProj, media);
          notify(`Proiectul „${liveProj.title}” a fost restaurat`);
          return;
        } catch {
          // Backend offline — fall back to IndexedDB snapshot
        }
      }

      applyRestoredState(cached, null);
      if (cached.project || cached.masterFile || cached.clipFiles?.length) {
        notify('Spațiul de lucru a fost restaurat din cache');
      }
    }
    restore();
    return () => {
      cancelled = true;
    };
  }, [refreshSavedProjects, applyRestoredState]);

  // Refresh server project list whenever Archive modal is opened
  useEffect(() => {
    if (archiveOpen) {
      refreshSavedProjects();
    }
  }, [archiveOpen, refreshSavedProjects]);

  const effectiveTitle =
    projectTitle ||
    project?.title ||
    stagedMaster?.name?.replace(/\.[^.]+$/, '') ||
    (stagedClips.length > 0 ? `Draft (${stagedClips.length} clipuri)` : '');

  const hasContent = Boolean(project || stagedMaster || stagedClips.length > 0);

  // Keep active session draft in IndexedDB so F5 doesn't wipe work-in-progress.
  // Does NOT overwrite savedProjects history until the user explicitly clicks "Salvează draft"!
  useEffect(() => {
    if (!hydratedRef.current || !hasContent) return;
    const key = archiveKey || (apiMode === 'live' && project?.id ? `live_${project.id}` : makeArchiveKey());
    if (key !== archiveKey) {
      setArchiveKey(key);
      return;
    }

    saveArchiveCache({
      archiveKey: key,
      title: effectiveTitle,
      isSample: isSampleProject,
      liveProjectId: apiMode === 'live' && project?.id ? project.id : null,
      apiMode,
      masterFile: stagedMaster,
      clipFiles: stagedClips,
      project: project ? { ...project, title: effectiveTitle || project.title } : null,
      variants,
      hookId,
      manualHook,
      selectedVariantId: selectedVariant?.id || null,
      generatePrefs,
      insightsDone,
      activeStep,
    });
  }, [
    archiveKey,
    hasContent,
    effectiveTitle,
    isSampleProject,
    project,
    variants,
    stagedMaster,
    stagedClips,
    apiMode,
    hookId,
    manualHook,
    selectedVariant,
    generatePrefs,
    insightsDone,
    activeStep,
  ]);

  const resetActiveWorkspace = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    setProgress(null);
    setProject(null);
    setProjectTitle('');
    setStagedMaster(null);
    setStagedClips([]);
    setHasDirtyStaged(false);
    setVariants([]);
    setSelectedVariant(null);
    setManualHook(null);
    setInsightsDone(false);
    setArchiveKey(null);
    setIsSampleProject(false);
    setHasUnsaved(false);
    setGeneratePrefs(DEFAULT_GENERATE_PREFS);
    setError(null);
    await clearArchiveCache();
  }, []);

  async function runPipeline(files, { freshArchiveKey = false, sample = false } = {}) {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (freshArchiveKey) setArchiveKey(makeArchiveKey());
    setIsSampleProject(sample);
    setHasUnsaved(true);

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
      if (!projectTitle || freshArchiveKey) {
        setProjectTitle(created.title || '');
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
      setHasUnsaved(true);
      notify('Analiză gata — apasă „Salvează draft” ca să păstrezi proiectul în Arhivă');
      return analyzed;
    } catch (err) {
      if (err.name === 'AbortError') return null;
      setProgress(null);
      setError(err.message || 'Eroare la încărcarea sau analiza proiectului.');
      return null;
    }
  }

  // Incremental file upload: keeps previously added videos & master in current archive
  async function handleAddFiles(files) {
    setError(null);
    const audioFiles = files.filter(isAudioFile);
    const videoFiles = files.filter(isVideoFile);

    if (!audioFiles.length && !videoFiles.length) {
      setError('Fișierele selectate nu sunt audio sau video suportate.');
      return;
    }

    if (!archiveKey) setArchiveKey(makeArchiveKey());
    setIsSampleProject(false);
    setHasUnsaved(true);

    const nextMaster = audioFiles[0] || stagedMaster;
    const nextClips = videoFiles.length ? mergeClips(stagedClips, videoFiles) : stagedClips;

    setStagedMaster(nextMaster);
    setStagedClips(nextClips);
    if (!projectTitle && nextMaster) {
      setProjectTitle(nextMaster.name.replace(/\.[^.]+$/, ''));
    }

    if (!nextMaster) {
      setHasDirtyStaged(true);
      notify(`${nextClips.length} ${nextClips.length === 1 ? 'clip adăugat' : 'clipuri adăugate'} — adaugă masterul audio sau salvează draft`);
      return;
    }
    if (nextClips.length === 0) {
      setHasDirtyStaged(true);
      notify(`Master „${nextMaster.name}” adăugat — adaugă clipuri video sau salvează draft`);
      return;
    }

    if (!project?.analysis) {
      await runPipeline([nextMaster, ...nextClips], { sample: false });
    } else {
      setHasDirtyStaged(true);
      notify(`${nextClips.length} clipuri în arhivă — apasă „Re-analizează” sau „Salvează draft”`);
    }
  }

  async function handleSample() {
    setStagedMaster(null);
    setStagedClips([]);
    setProjectTitle('');
    setHasDirtyStaged(false);
    setGeneratePrefs(DEFAULT_GENERATE_PREFS);
    return runPipeline(null, { freshArchiveKey: true, sample: true });
  }

  function handleRemoveStagedClip(fileToRemove) {
    setStagedClips((cur) => cur.filter((f) => !(f.name === fileToRemove.name && f.size === fileToRemove.size)));
    setHasDirtyStaged(true);
    setHasUnsaved(true);
  }

  /**
   * Explicitly saves the current project draft WITH ALL its videos & master audio
   * into the Project Archive (IndexedDB + backend title sync if Live).
   */
  async function handleSaveDraft() {
    if (!hasContent) return;
    setSaving(true);
    try {
      const key = archiveKey || (apiMode === 'live' && project?.id ? `live_${project.id}` : makeArchiveKey());
      setArchiveKey(key);

      const { masterFile, clipFiles } = await collectAllProjectMediaFiles(project, stagedMaster, stagedClips);
      if (masterFile && masterFile !== stagedMaster) setStagedMaster(masterFile);
      if (clipFiles.length !== stagedClips.length) setStagedClips(clipFiles);

      if (apiMode === 'live' && project?.id && effectiveTitle) {
        await api.renameProject(project.id, effectiveTitle);
      }

      const payload = {
        archiveKey: key,
        title: effectiveTitle,
        isSample: isSampleProject,
        liveProjectId: apiMode === 'live' && project?.id ? project.id : null,
        apiMode,
        masterFile,
        clipFiles,
        project: project ? { ...project, title: effectiveTitle || project.title } : null,
        variants,
        hookId,
        manualHook,
        selectedVariantId: selectedVariant?.id || null,
        generatePrefs,
        insightsDone,
        activeStep,
      };

      await saveArchiveCache(payload);
      const summary = await saveProjectToHistory(payload);
      await refreshSavedProjects();
      setHasUnsaved(false);

      const mediaCount = clipFiles.length + (masterFile ? 1 : 0);
      notify(
        `Draft „${summary?.title || effectiveTitle}” salvat în Arhivă (${clipFiles.length} video${masterFile ? ' + 1 audio' : ''}${mediaCount === 0 ? ', metadate' : ''})`
      );
    } finally {
      setSaving(false);
    }
  }

  /**
   * Discards current unsaved draft without saving it to Project Archive.
   * Existing saved projects in the Archive remain untouched.
   */
  async function handleDiscardDraft() {
    await resetActiveWorkspace();
    setActiveStep(1);
    notify('Draft-ul curent a fost eliminat fără salvare');
  }

  async function handleRenameActiveProject(newTitle) {
    setProjectTitle(newTitle);
    setProject((cur) => (cur ? { ...cur, title: newTitle } : cur));
    setHasUnsaved(true);
    if (apiMode === 'live' && project?.id) {
      await api.renameProject(project.id, newTitle);
    }
    if (archiveKey && savedProjects.some((p) => p.archiveKey === archiveKey)) {
      await renameSavedProject(archiveKey, newTitle);
      await refreshSavedProjects();
    }
    notify(`Proiect redenumit în „${newTitle}”`);
  }

  async function handleRenameArchivedProject(summary, newTitle) {
    if (summary.liveProjectId) {
      await api.renameProject(summary.liveProjectId, newTitle);
    }
    await renameSavedProject(summary.archiveKey, newTitle);
    if (summary.archiveKey === archiveKey) {
      setProjectTitle(newTitle);
      setProject((cur) => (cur ? { ...cur, title: newTitle } : cur));
    }
    await refreshSavedProjects();
    notify(`Proiect redenumit în „${newTitle}”`);
  }

  async function handleNewProject() {
    await resetActiveWorkspace();
    setArchiveOpen(false);
    setActiveStep(1);
    notify('Spațiu curat pregătit pentru un proiect nou');
  }

  /**
   * Opens a saved project from the Archive and pulls ALL of its videos, master audio,
   * analysis, and variants straight into the active Archive workspace.
   */
  async function handleOpenSavedProject(summary) {
    if (abortRef.current) abortRef.current.abort();
    setProgress(null);
    setError(null);
    setActiveShotIdx(-1);

    const rec = await loadSavedProject(summary.archiveKey);
    const liveId = summary.liveProjectId || rec?.liveProjectId || null;

    if (liveId) {
      try {
        const liveProj = await api.getProject(liveId);
        // Pull all server videos + audio into stagedMaster & stagedClips so they appear in the current archive
        const media = await collectAllProjectMediaFiles(liveProj, rec?.masterFile, rec?.clipFiles);
        setArchiveKey(summary.archiveKey);
        applyRestoredState(rec || { isSample: summary.isSample, title: summary.title }, liveProj, media);
        setHasUnsaved(false);
        setArchiveOpen(false);
        if (activeStep !== 'all') setActiveStep(1);
        notify(
          `Încărcat în arhiva actuală: „${liveProj.title}” (${Math.max(liveProj.clips.length, media.clipFiles.length)} clipuri${media.masterFile || liveProj.master ? ' + 1 audio' : ''})`
        );
        return;
      } catch {
        // Backend offline — fall back to IndexedDB snapshot
      }
    }

    if (!rec) {
      setError('Proiectul este pe server, dar backend-ul FastAPI nu răspunde acum.');
      return;
    }

    setArchiveKey(rec.archiveKey);
    applyRestoredState(rec, null);
    setHasUnsaved(false);
    setArchiveOpen(false);
    if (activeStep !== 'all') setActiveStep(1);
    const totalClips = Math.max(rec.clipFiles?.length || 0, rec.project?.clips?.length || 0);
    notify(
      `Încărcat în arhiva actuală: „${rec.title}” (${totalClips} clipuri${rec.masterFile || rec.masterName ? ' + 1 audio' : ''})`
    );
  }

  async function handleDeleteSavedProject(summary) {
    if (summary.liveProjectId) {
      await api.deleteProject(summary.liveProjectId);
    }
    await deleteSavedProject(summary.archiveKey);
    if (summary.archiveKey === archiveKey) {
      setHasUnsaved(true);
    }
    await refreshSavedProjects();
    notify(`Proiectul „${summary.title}” a fost șters din Arhivă`);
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
          targetProject = await runPipeline([stagedMaster, ...stagedClips], { sample: false });
        } else {
          targetProject = await handleSample();
        }
        if (!targetProject?.analysis) return;
      }
      const vs = await api.generateVariants(targetProject, opts);
      setApiMode(api.getApiMode());
      setVariants(vs);
      setSelectedVariant(vs[0] || null);
      setHasUnsaved(true);
      notify(`${vs.length} ${vs.length === 1 ? 'variantă generată' : 'variante generate'} — apasă „Salvează draft” pentru a le păstra`);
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
    setHasUnsaved(true);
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
    hasUnsaved,
    saving,
    progress,
    onFiles: handleAddFiles,
    onAnalyzeStaged: () =>
      stagedMaster && stagedClips.length > 0 && runPipeline([stagedMaster, ...stagedClips], { sample: false }),
    onRemoveStagedClip: handleRemoveStagedClip,
    onSaveDraft: handleSaveDraft,
    onDiscardDraft: handleDiscardDraft,
    onSample: handleSample,
  };

  const generatePanelProps = {
    busy,
    hasAnalysis: Boolean(analysis),
    hook,
    prefs: generatePrefs,
    onChangePrefs: (next) => {
      setGeneratePrefs(next);
      if (hasContent) setHasUnsaved(true);
    },
    onGenerate: generate,
  };

  return (
    <>
      <Header
        activeStep={activeStep}
        completed={completed}
        title={effectiveTitle}
        mode={apiMode}
        savedCount={savedProjects.length}
        hasContent={hasContent}
        hasUnsaved={hasUnsaved}
        saving={saving}
        onSelectStep={(step) => {
          setActiveStep(step);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onRenameTitle={handleRenameActiveProject}
        onSaveDraft={handleSaveDraft}
        onDiscardDraft={handleDiscardDraft}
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
                  setHasUnsaved(true);
                }}
                onManualHook={(h) => {
                  setManualHook(h);
                  setSelectedVariant(null);
                  setHasUnsaved(true);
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
              <GeneratePanel {...generatePanelProps} />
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
              onInsightsDone={() => {
                setInsightsDone(true);
                if (hasContent) setHasUnsaved(true);
              }}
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
                    setHasUnsaved(true);
                  }}
                  onManualHook={(h) => {
                    setManualHook(h);
                    setSelectedVariant(null);
                    setHasUnsaved(true);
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
                    setHasUnsaved(true);
                  }}
                  onManualHook={(h) => {
                    setManualHook(h);
                    setSelectedVariant(null);
                    setHasUnsaved(true);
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
                  <GeneratePanel {...generatePanelProps} />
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
                  onCorrected={addCorrected}
                  onInsightsDone={() => {
                    setInsightsDone(true);
                    if (hasContent) setHasUnsaved(true);
                  }}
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
        hasContent={hasContent}
        hasUnsaved={hasUnsaved}
        saving={saving}
        busy={!!progress || busy}
        onClose={() => setArchiveOpen(false)}
        onOpenProject={handleOpenSavedProject}
        onRenameProject={handleRenameArchivedProject}
        onSaveDraft={handleSaveDraft}
        onDiscardDraft={handleDiscardDraft}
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
