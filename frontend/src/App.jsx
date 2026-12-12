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

/**
 * Merges server variants with locally saved/generated variants without losing generated or corrected edits.
 */
function mergeVariantLists(serverVariants, savedVariants) {
  const byId = new Map();
  for (const v of savedVariants || []) {
    if (v?.id) byId.set(v.id, v);
  }
  for (const v of serverVariants || []) {
    if (!v?.id) continue;
    const prev = byId.get(v.id);
    byId.set(v.id, {
      ...(prev || {}),
      ...v,
      video_url: v.video_url || prev?.video_url || null,
      shots: v.shots?.length ? v.shots : prev?.shots || [],
    });
  }
  return Array.from(byId.values());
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
  const [insightsState, setInsightsState] = useState(null);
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
  const unsavedLiveIdRef = useRef(null);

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
    setInsightsDone(Boolean(rec?.insightsDone || rec?.insightsState?.metrics));
    setInsightsState(rec?.insightsState || null);
    setGeneratePrefs({ ...DEFAULT_GENERATE_PREFS, ...(rec?.generatePrefs || {}) });

    if (liveProj) {
      // Merge server project with saved local edits/generated variants so nothing generated is lost
      const savedVariants = rec?.variants?.length ? rec.variants : rec?.project?.variants || [];
      const mergedVariants = mergeVariantLists(liveProj.variants || [], savedVariants);
      const mergedProj = {
        ...liveProj,
        title: rec?.title || liveProj.title,
        clips: liveProj.clips?.length ? liveProj.clips : rec?.project?.clips || [],
        analysis: liveProj.analysis || rec?.project?.analysis || null,
        variants: mergedVariants,
      };
      const rehydratedLive = rehydrateMediaUrls(mergedProj, mergedVariants, masterFile, clipFiles);

      setApiMode('live');
      api.setApiMode('live');
      setProject(rehydratedLive.project);
      setProjectTitle(rehydratedLive.project?.title || liveProj.master?.name || '');
      setHookId(rec?.hookId || rehydratedLive.project?.analysis?.hooks?.[0]?.id || 'h1');
      setManualHook(rec?.manualHook || null);
      setVariants(rehydratedLive.variants);
      const picked =
        (rec?.selectedVariantId && rehydratedLive.variants.find((v) => v.id === rec.selectedVariantId)) ||
        rehydratedLive.variants[0] ||
        null;
      setSelectedVariant(picked);
      return;
    }

    const savedVariants = rec?.variants?.length ? rec.variants : rec?.project?.variants || [];
    const rehydrated = rehydrateMediaUrls(rec?.project || null, savedVariants, masterFile, clipFiles);
    const restoredMode = rec?.apiMode || (rehydrated.project ? 'mock' : null);
    setApiMode(restoredMode);
    if (restoredMode) api.setApiMode(restoredMode);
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
          notify(`Proiectul „${cached.title || liveProj.title}” a fost restaurat`);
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

  // Refresh server project list whenever Proiectele mele modal is opened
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
  // Does NOT create entries in Proiectele mele until the user clicks "Salvează draft".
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
      liveProjectId: apiMode === 'live' && project?.id && project.id !== 'demo' ? project.id : null,
      apiMode,
      masterFile: stagedMaster,
      clipFiles: stagedClips,
      project: project ? { ...project, title: effectiveTitle || project.title, variants } : null,
      variants,
      hookId,
      manualHook,
      selectedVariantId: selectedVariant?.id || null,
      generatePrefs,
      insightsDone,
      insightsState,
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
    insightsState,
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
    setInsightsState(null);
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

    const prevArchiveKey = archiveKey;
    const existingLiveId = !freshArchiveKey && apiMode === 'live' && project?.id ? project.id : null;
    const activeKey = freshArchiveKey ? makeArchiveKey() : prevArchiveKey || makeArchiveKey();
    setArchiveKey(activeKey);
    setIsSampleProject(sample);
    setHasUnsaved(true);

    setError(null);
    setVariants([]);
    setSelectedVariant(null);
    setManualHook(null);
    setInsightsDone(false);
    setInsightsState(null);
    setActiveShotIdx(-1);

    try {
      setProgress({ stage: 'Se încarcă fișierele…', done: 0, total: files?.length || 0 });
      const created = await api.createProject(files, {
        projectId: existingLiveId,
        title: freshArchiveKey ? '' : effectiveTitle,
        replace: Boolean(existingLiveId),
      });
      const mode = api.getApiMode();
      setApiMode(mode);

      // If a local draft got promoted to a real backend project id, migrate its archiveKey cleanly (no duplicates!)
      if (mode === 'live' && created.id) {
        const liveKey = `live_${created.id}`;
        if (!existingLiveId) unsavedLiveIdRef.current = created.id;
        if (activeKey && activeKey !== liveKey) {
          await deleteSavedProject(activeKey);
        }
        setArchiveKey(liveKey);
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
      notify('Analiză gata — apasă „Salvează draft” ca să actualizezi proiectul');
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
   * Updates the CURRENT project in place (same archiveKey — never creates duplicates!)
   * saving ALL media files + analysis + manualHook + generated/corrected variants + insights.
   */
  async function handleSaveDraft() {
    if (!hasContent) return;
    setSaving(true);
    try {
      const liveId = apiMode === 'live' && project?.id && project.id !== 'demo' ? project.id : null;
      // Always keep the current archiveKey stable; only normalize to live_<id> if we have a liveId
      const targetKey = liveId ? `live_${liveId}` : archiveKey || makeArchiveKey();
      if (archiveKey && archiveKey !== targetKey) {
        await deleteSavedProject(archiveKey);
      }
      setArchiveKey(targetKey);

      const { masterFile, clipFiles } = await collectAllProjectMediaFiles(project, stagedMaster, stagedClips);
      if (masterFile && masterFile !== stagedMaster) setStagedMaster(masterFile);
      if (clipFiles.length !== stagedClips.length) setStagedClips(clipFiles);

      if (liveId && effectiveTitle) {
        await api.renameProject(liveId, effectiveTitle);
      }

      const syncedProject = project
        ? { ...project, title: effectiveTitle || project.title, variants }
        : null;

      const payload = {
        archiveKey: targetKey,
        title: effectiveTitle,
        isSample: isSampleProject,
        liveProjectId: liveId,
        apiMode,
        masterFile,
        clipFiles,
        project: syncedProject,
        variants,
        hookId,
        manualHook,
        selectedVariantId: selectedVariant?.id || null,
        generatePrefs,
        insightsDone,
        insightsState,
        activeStep,
      };

      await saveArchiveCache(payload);
      const summary = await saveProjectToHistory(payload);
      unsavedLiveIdRef.current = null;
      await refreshSavedProjects();
      setHasUnsaved(false);

      notify(
        `Proiectul „${summary?.title || effectiveTitle}” a fost salvat (${clipFiles.length} video${masterFile ? ' + 1 audio' : ''}${variants.length ? ` · ${variants.length} variante` : ''})`
      );
    } finally {
      setSaving(false);
    }
  }

  /**
   * Discards current unsaved draft without saving it to Proiectele mele.
   */
  async function handleDiscardDraft() {
    const tempLiveId = unsavedLiveIdRef.current;
    unsavedLiveIdRef.current = null;
    setArchiveOpen(false);
    await resetActiveWorkspace();
    if (tempLiveId) {
      await api.deleteProject(tempLiveId);
      await refreshSavedProjects();
    }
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
   * Opens a saved project from Proiectele mele and pulls ALL its videos, master audio,
   * analysis, manualHook, generated/corrected variants, and insights into the active workspace.
   */
  async function handleOpenSavedProject(summary) {
    if (abortRef.current) abortRef.current.abort();
    unsavedLiveIdRef.current = null;
    setProgress(null);
    setError(null);
    setActiveShotIdx(-1);

    const rec = await loadSavedProject(summary.archiveKey);
    const liveId = summary.liveProjectId || rec?.liveProjectId || null;

    if (liveId) {
      try {
        const liveProj = await api.getProject(liveId);
        const media = await collectAllProjectMediaFiles(liveProj, rec?.masterFile, rec?.clipFiles);
        setArchiveKey(summary.archiveKey);
        applyRestoredState(rec || { isSample: summary.isSample, title: summary.title }, liveProj, media);
        setHasUnsaved(false);
        setArchiveOpen(false);
        if (activeStep !== 'all') setActiveStep(1);
        const vCount = Math.max(liveProj.variants.length, rec?.variants?.length || 0);
        notify(
          `Încărcat: „${rec?.title || liveProj.title}” (${Math.max(liveProj.clips.length, media.clipFiles.length)} clipuri${vCount ? ` · ${vCount} variante` : ''})`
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
    const vCount = rec.variants?.length || rec.project?.variants?.length || 0;
    notify(
      `Încărcat: „${rec.title}” (${totalClips} clipuri${vCount ? ` · ${vCount} variante` : ''})`
    );
  }

  async function handleDeleteSavedProject(summary) {
    try {
      const isActive =
        summary.archiveKey === archiveKey ||
        Boolean(summary.liveProjectId && project?.id && summary.liveProjectId === project.id);

      // Unmount active media elements and clear ACTIVE_KEY first so Windows/browser release file handles
      if (isActive) {
        await resetActiveWorkspace();
      }

      // Remove from local IndexedDB (both archiveKey and any duplicate matching liveProjectId)
      await deleteSavedProject(summary.archiveKey, summary.liveProjectId);
      setSavedProjects((cur) => cur.filter((p) => p.archiveKey !== summary.archiveKey));

      if (summary.liveProjectId) {
        const res = await api.deleteProject(summary.liveProjectId);
        if (!res.ok) {
          setError(`Șters local, dar backend-ul a răspuns cu ${res.error} (repornește uvicorn dacă nu s-a reîncărcat).`);
          await refreshSavedProjects();
          return;
        }
      }

      await refreshSavedProjects();
      notify(`Proiectul „${summary.title}” a fost șters din Proiectele mele`);
    } catch (err) {
      setError(err?.message || 'Nu s-a putut șterge proiectul.');
    }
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
      setProject((cur) => (cur ? { ...cur, variants: vs } : cur));
      setSelectedVariant(vs[0] || null);
      setHasUnsaved(true);
      notify(`${vs.length} ${vs.length === 1 ? 'variantă generată' : 'variante generate'} — apasă „Salvează draft” pentru a actualiza proiectul`);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError(err.message || 'Eroare la generarea variantelor.');
      }
    } finally {
      setBusy(false);
    }
  }

  function addCorrected(v) {
    setVariants((cur) => {
      const next = [...cur, v];
      setProject((p) => (p ? { ...p, variants: next } : p));
      return next;
    });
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
    progress,
    onFiles: handleAddFiles,
    onAnalyzeStaged: () =>
      stagedMaster && stagedClips.length > 0 && runPipeline([stagedMaster, ...stagedClips], { sample: false }),
    onRemoveStagedClip: handleRemoveStagedClip,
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

  const insightsProps = {
    project,
    variants,
    mode: apiMode,
    savedState: insightsState,
    onStateChange: (next) => {
      setInsightsState(next);
      if (hasContent) setHasUnsaved(true);
    },
    onCorrected: addCorrected,
    onInsightsDone: () => {
      setInsightsDone(true);
      if (hasContent) setHasUnsaved(true);
    },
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

            <InsightsPanel {...insightsProps} />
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
                <InsightsPanel {...insightsProps} />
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
