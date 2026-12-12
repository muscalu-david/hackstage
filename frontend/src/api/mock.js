// Local mock backend used automatically when FastAPI (:8000) is not running yet.
// Mirrors the real API contract from docs/GHID.md so Role C can develop & demo independently.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function seeded(seed) {
  let s = Math.abs(Math.floor(seed)) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const SONG = { duration: 200, bpm: 120 };
const CHORUSES = [
  [62, 78],
  [110, 126],
  [160, 176],
];

const SAMPLE_CLIPS = [
  { name: 'IMG_4821.mov', kind: 'live_stage', shot_scale: 'close_up', description: 'Artist singing chorus under warm stage lights' },
  { name: 'IMG_4833.mov', kind: 'live_stage', shot_scale: 'medium', description: 'Front-row angle of artist with microphone' },
  { name: 'VID_20261020_2214.mp4', kind: 'live_stage', shot_scale: 'wide', description: 'Wide stage shot during chorus drop' },
  { name: 'IMG_4840.mov', kind: 'live_stage', shot_scale: 'close_up', description: 'Tight handheld closeup at chorus peak' },
  { name: 'crowd_07.mp4', kind: 'crowd', shot_scale: 'wide', description: 'Crowd jumping with phone lights raised' },
  { name: 'crowd_12.mp4', kind: 'crowd', shot_scale: 'medium', description: 'Fans singing chorus together in front row' },
  { name: 'crowd_15.mp4', kind: 'crowd', shot_scale: 'wide', description: 'Venue lights sweeping across audience' },
  { name: 'backstage_02.mov', kind: 'backstage', shot_scale: 'medium', description: 'Walking toward stage ramp before show' },
  { name: 'backstage_05.mov', kind: 'backstage', shot_scale: 'close_up', description: 'Pre-show mic check in backstage corridor' },
];

const TEXTS = {
  RO: [
    'partea asta sună altfel live',
    'când toată sala știe refrenul',
    'din seara asta pe scenă',
    'încă una de pe piesa nouă',
    'cum vi se pare live?',
  ],
  EN: [
    'hearing the room sing this back',
    'from last night on stage',
    'my favourite part of the track',
    'one more clip from the new song',
    'how does this sound live?',
  ],
  ES: [
    'esta parte suena distinto en vivo',
    'cuando todo el lugar canta el coro',
    'de anoche en el escenario',
    'un adelanto más del tema nuevo',
    '¿qué tal suena en vivo?',
  ],
  TR: [
    'bu kısım canlıda bambaşka',
    'tüm salon nakaratı söylerken',
    'dün gece sahneden bir an',
    'yeni parçadan küçük bir kesit',
    'canlıda nasıl olmuş?',
  ],
};

const VIBE_TEXTS = {
  lyric: {
    RO: ['refrenul care a rămas cu noi', 'partea mea preferată din piesă', 'versul ăsta pe scenă', 'așa sună pe bune'],
    EN: ['my favourite part of the track', 'the line everyone sang back', 'this chorus on stage', 'how it actually sounds live'],
    ES: ['mi parte favorita de la canción', 'el verso que cantaron todos', 'este coro en directo', 'así suena en realidad'],
    TR: ['şarkının en sevdiğim kısmı', 'herkesin eşlik ettiği o söz', 'bu nakarat sahnede', 'canlıda tam olarak böyle'],
  },
  story: {
    RO: ['am scris piesa asta într-o singură noapte', 'nu mă așteptam să o cântați așa tare', 'momentul ăsta chiar a contat', 'ceva sincer din studio pe imagini live'],
    EN: ['wrote this one in a single night', "didn't expect you to sing it back like this", 'this moment actually meant a lot', "still can't believe how this sounded"],
    ES: ['escribimos esto en una sola noche', 'no esperaba escucharla cantada así', 'este momento de verdad importó', 'todavía pensando en esa noche'],
    TR: ['bu parçayı tek gecede yazdık', 'böyle eşlik edeceğinizi beklemiyordum', 'bu an gerçekten çok şey ifade etti', 'hala o gecenin etkisindeyim'],
  },
  live: {
    RO: ['seara asta, live', 'mulțimea pe refren', 'prima dată când o cântăm așa', 'din mijlocul concertului'],
    EN: ['tonight, live', 'the crowd on the chorus', 'first time playing this one out', 'straight from the show'],
    ES: ['esta noche, en vivo', 'el público en el coro', 'primera vez tocándola en directo', 'directo desde el concierto'],
    TR: ['bu gece canlı', 'nakaratta tüm kalabalık', 'bunu sahnede ilk kez çalıyoruz', 'konserden direkt bir an'],
  },
  question: {
    RO: ['cum vi se pare live?', 'o scoatem vineri?', 'varianta asta sau acustic?', 'care parte vă place mai mult?'],
    EN: ['how does this sound live?', 'should this be the next single?', 'this version or stripped back?', 'which part are you keeping on repeat?'],
    ES: ['¿qué tal suena en vivo?', '¿la sacamos este viernes?', '¿esta versión o acústica?', '¿qué parte les gusta más?'],
    TR: ['canlıda nasıl olmuş?', 'cuma günü yayınlayalım mı?', 'bu versiyon mu akustik mi?', 'en çok hangi kısmı sevdiniz?'],
  },
};

const CAPTIONS = {
  RO: {
    caption: 'Când toată sala cântă refrenul mai tare decât boxele. Sunetul oficial pe imagini live.',
    hashtags: ['#livemusic', '#concert', '#muzicaromaneasca', '#pov', '#backstage'],
  },
  EN: {
    caption: 'When the whole crowd sings the chorus louder than the PA. Studio master synced to live footage.',
    hashtags: ['#livemusic', '#concerttok', '#newmusic', '#pov', '#frontrow'],
  },
  ES: {
    caption: 'Cuando todo el público canta el coro más fuerte que el escenario. Audio oficial en vivo.',
    hashtags: ['#musicaenvivo', '#concierto', '#nuevoestreno', '#pov', '#enDirecto'],
  },
  TR: {
    caption: 'Tüm salon nakaratı tek ses söylediğinde. Canlı görüntüler stüdyo sesiyle senkron.',
    hashtags: ['#canlımüzik', '#konser', '#yenimüzik', '#pov', '#sahne'],
  },
};

export const SCALE_RO = { close_up: 'prim-plan', medium: 'plan mediu', wide: 'plan larg' };
export const RHYTHM_RO = { 1: 'pe beat', 2: 'pe 2 beat-uri', 4: 'pe măsură' };

function kindFromName(name, rnd) {
  const n = name.toLowerCase();
  if (n.includes('backstage')) return 'backstage';
  if (n.includes('crowd')) return 'crowd';
  return rnd() > 0.2 ? 'live_stage' : 'crowd';
}

export function buildLocalPlan(project, hook, { beatsPerShot = 2, firstShot = 'close_up', seed = 1 } = {}) {
  if (!project || !hook) return [];
  const bpm = project.analysis?.bpm || SONG.bpm;
  const beat = 60 / bpm;
  const rnd = seeded(seed * 97 + Math.round(hook.start));
  const slot = beat * beatsPerShot;
  const n = Math.max(1, Math.round((hook.end - hook.start) / slot));
  const okClips = (project.clips || []).filter((c) => c.status === 'ok');
  const lips = okClips.filter((c) => c.lip);
  const brolls = okClips.filter((c) => !c.lip);
  const shots = [];
  let prev = null;

  for (let i = 0; i < n; i++) {
    const t0 = hook.start + i * slot;
    let pool = lips.filter((c) => c.align && c.align.start <= t0 && c.align.end >= t0 + slot);
    if (i === 0) {
      const pref = okClips.filter((c) => c.shot_scale === firstShot);
      if (pref.length) pool = pref;
    }
    if (!pool.length || (i > 0 && rnd() < 0.3)) {
      pool = brolls.length ? brolls : lips.length ? lips : okClips;
    }
    let pick = pool[Math.floor(rnd() * pool.length)];
    if (pick && prev && pick.id === prev.id && pool.length > 1) {
      pick = pool.find((c) => c.id !== prev.id) || pick;
    }
    if (!pick) break;
    const clipStart = pick.align ? Math.max(0, t0 - pick.align.start + (pick.align.clip_start || 0)) : rnd() * 4;
    shots.push({
      i,
      clip_start: clipStart,
      master_start: t0,
      duration: slot,
      start: t0,
      end: t0 + slot,
      clip_id: pick.id,
      clip_name: pick.name,
      url: pick.url || null,
      lip: !!pick.lip,
    });
    prev = pick;
  }
  return shots;
}

export function mockCreateProject(files) {
  const list = Array.from(files || []);
  const videos = list.filter((f) => f.type?.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name || ''));
  const audio = list.find((f) => f.type?.startsWith('audio/') || /\.(wav|mp3|flac|m4a|aiff)$/i.test(f.name || ''));

  const clips = (videos.length ? videos : SAMPLE_CLIPS).map((f, i) => ({
    id: `c${i + 1}`,
    name: f.name,
    url: f instanceof File ? URL.createObjectURL(f) : null,
    thumbnail_url: null,
    status: 'pending',
    kind: f.kind,
    shot_scale: f.shot_scale,
    description: f.description,
    has_audio: true,
    conf: null,
    lip: false,
    align: null,
  }));

  return {
    id: 'demo',
    title: audio ? audio.name.replace(/\.[^.]+$/, '') : 'Sample Session · Live Arena',
    master: {
      name: audio ? audio.name : 'master_studio_demo.wav',
      url: audio instanceof File ? URL.createObjectURL(audio) : null,
      duration: SONG.duration,
      bpm: SONG.bpm,
    },
    clips,
    analysis: null,
    variants: [],
    job: { state: 'idle', stage: '', done: 0, total: clips.length, error: null },
  };
}

async function decodeRealAudio(url) {
  if (!url || typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  try {
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    const buf = await ctx.decodeAudioData(arr);
    const data = buf.getChannelData(0);
    const buckets = 200;
    const step = Math.max(1, Math.floor(data.length / buckets));
    const rawPeaks = [];
    let maxPeak = 0.001;
    for (let i = 0; i < buckets; i++) {
      const start = i * step;
      const end = Math.min(data.length, start + step);
      let peak = 0;
      const stride = Math.max(1, Math.floor((end - start) / 256));
      for (let j = start; j < end; j += stride) {
        const v = Math.abs(data[j]);
        if (v > peak) peak = v;
      }
      if (peak > maxPeak) maxPeak = peak;
      rawPeaks.push(peak);
    }
    const peaks = rawPeaks.map((p) => Math.max(0.08, p / maxPeak));
    return { duration: buf.duration, peaks };
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => {});
  }
}

export async function mockAnalyze(project, onProgress, signal) {
  const rnd = seeded(42);
  const decoded = await decodeRealAudio(project.master?.url);
  const songDuration = decoded?.duration ? Math.max(16, Math.round(decoded.duration)) : SONG.duration;
  const scaleT = songDuration / SONG.duration;
  const hookLen = Math.min(16, Math.max(8, Math.floor(songDuration * 0.25)));
  const scaledChoruses = CHORUSES.map(([a, b]) => {
    const s = Math.min(Math.max(0, Math.round(a * scaleT)), Math.max(0, songDuration - hookLen));
    return [s, Math.min(songDuration, s + hookLen)];
  });

  const clips = [];

  for (let i = 0; i < project.clips.length; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await sleep(160 + rnd() * 200);
    const c = project.clips[i];
    const kind = c.kind || kindFromName(c.name, rnd);
    const conf = kind === 'live_stage' ? 0.72 + rnd() * 0.25 : kind === 'crowd' ? 0.24 + rnd() * 0.3 : null;
    const lip = conf != null && conf >= 0.6;
    const chorus = scaledChoruses[Math.floor(rnd() * scaledChoruses.length)];
    const start = Math.max(0, Math.min(songDuration - 8, chorus[0] - 3 + rnd() * 5));
    const duration = Math.min(songDuration - start, 12 + rnd() * 8);

    clips.push({
      ...c,
      status: 'ok',
      kind,
      shot_scale: c.shot_scale || ['close_up', 'medium', 'wide'][Math.floor(rnd() * 3)],
      performer_visible: kind === 'live_stage',
      quality: kind === 'live_stage' ? 4 + Math.round(rnd()) : 3 + Math.round(rnd()),
      issues: [],
      description: c.description || (kind === 'crowd' ? 'Audience energy shot' : kind === 'backstage' ? 'Backstage preparation moment' : 'Live stage performance clip'),
      conf,
      lip,
      align:
        conf == null
          ? null
          : {
              clip_id: c.id,
              clip_start: 0.4,
              master_start: start,
              duration,
              confidence: conf,
              start,
              end: start + duration,
            },
    });

    onProgress?.({
      ...project,
      clips: [...clips, ...project.clips.slice(i + 1)],
      job: {
        state: 'running',
        stage: `Ingest + aliniere (${i + 1}/${project.clips.length})`,
        done: i + 1,
        total: project.clips.length,
        error: null,
      },
    });
  }

  await sleep(240);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  let peaks = decoded?.peaks;
  if (!peaks) {
    peaks = [];
    for (let i = 0; i < 200; i++) {
      const t = (i / 200) * songDuration;
      const inCh = scaledChoruses.some(([a, b]) => t >= a && t < b);
      const env = t < 8 ? 0.28 : inCh ? 1 : 0.52 + 0.16 * Math.sin(t / 9);
      peaks.push(Math.min(1, env * (0.52 + 0.48 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)))));
    }
  }

  const hooks = [
    {
      id: 'h1',
      start: scaledChoruses[0][0],
      end: scaledChoruses[0][1],
      score: 0.91,
      reason: 'Prima apariție a refrenului, energie maximă și cea mai bună acoperire lip-sync din clipuri.',
      lyrics: '„Aprindem noaptea toată când intră refrenul / Nu mai plecăm acasă până la răsărit”',
    },
    {
      id: 'h2',
      start: scaledChoruses[1][0],
      end: scaledChoruses[1][1],
      score: 0.84,
      reason: 'Al doilea refren; reacție puternică a publicului, ideal pentru variante orientate pe atmosferă.',
      lyrics: '„Ridică mâinile sus, toată sala cântă tare / Nimeni nu uită seara asta”',
    },
    {
      id: 'h3',
      start: scaledChoruses[2][0],
      end: scaledChoruses[2][1],
      score: 0.8,
      reason: 'Refrenul final cu aranjament plin; funcționează bine cu tăieturi rapide pe beat.',
      lyrics: '„Încă o dată pe refren, volumul la maxim / Sunetul ăsta rămâne cu noi”',
    },
  ];

  const beats = [];
  const downbeats = [];
  const beatStep = 60 / SONG.bpm;
  for (let b = 0; b * beatStep < songDuration; b++) {
    const ts = b * beatStep;
    beats.push(ts);
    if (b % 4 === 0) downbeats.push(ts);
  }

  return {
    ...project,
    master: { ...project.master, duration: songDuration, bpm: SONG.bpm, peaks },
    clips,
    analysis: {
      duration: songDuration,
      bpm: SONG.bpm,
      beats,
      downbeats,
      peaks,
      hooks,
      lyrics: hooks[0].lyrics,
    },
    job: { state: 'done', stage: 'Analiză completă', done: clips.length, total: clips.length, error: null },
  };
}

export async function mockGenerateVariants(
  project,
  {
    count,
    langs,
    hookOverride,
    lipsyncOnly = false,
    multicam = false,
    audioMode = 'studio',
    rawAudioMix = 0,
    dropAt = 2.5,
    crossfade = 0.4,
    fadeDirection = 'raw_to_studio',
    clipIds = null,
    pace = 'auto',
    vibe = 'auto',
  },
  signal
) {
  await sleep(750 + count * 180);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const { hooks } = project.analysis;
  const scales = ['close_up', 'wide', 'medium'];
  const rhythms = [2, 1, 4];
  const paceMap = { fast: 1, balanced: 2, smooth: 4 };
  const filteredProject =
    clipIds && clipIds.length > 0
      ? { ...project, clips: (project.clips || []).filter((c) => clipIds.includes(c.id)) }
      : project;
  const arrow = fadeDirection === 'studio_to_raw' ? 'Studio → Raw' : 'Raw → Studio';
  const audioLabel =
    audioMode === 'raw_drop'
      ? `Crossfade ${arrow} @${Number(dropAt).toFixed(1)}s (${Number(crossfade).toFixed(1)}s)`
      : audioMode === 'blend' && rawAudioMix > 0.01
        ? `Mix Raw ${Math.round(rawAudioMix * 100)}% + Studio`
        : '';

  return Array.from({ length: count }, (_, i) => {
    const hook = hookOverride || hooks[i % hooks.length];
    const lang = langs[i % langs.length];
    const first_shot = scales[i % scales.length];
    const beats_per_shot = paceMap[pace] || rhythms[(i + Math.floor(i / 3)) % rhythms.length];
    const vibeBank = VIBE_TEXTS[vibe];
    const list = (vibeBank && (vibeBank[lang] || vibeBank.EN)) || TEXTS[lang] || TEXTS.EN;
    const meta = CAPTIONS[lang] || CAPTIONS.EN;
    const shots = buildLocalPlan(filteredProject, hook, {
      beatsPerShot: beats_per_shot,
      firstShot: first_shot,
      seed: i + 1,
    });
    const nAngles = new Set(shots.map((s) => s.clip_id)).size;
    const nCuts = Math.max(0, shots.length - 1);
    const hookLabel = multicam
      ? `Multi-Cam (${nAngles} unghiuri)`
      : hook.id === 'manual'
        ? 'Manual'
        : `Hook #${Math.max(1, hooks.indexOf(hook) + 1)}`;
    const modeLabel = multicam
      ? `Multi-Cam · ${nAngles} unghiuri · ${nCuts} cut-uri`
      : lipsyncOnly
        ? 'Lip-Sync pur'
        : '';
    const paramParts = [
      `shot 1: ${SCALE_RO[first_shot]}`,
      `tăieturi ${RHYTHM_RO[beats_per_shot]}`,
      modeLabel,
      audioLabel,
    ].filter(Boolean);

    return {
      id: `v${i + 1}`,
      name: `V${i + 1} · ${hookLabel}`,
      hook,
      lang,
      first_shot,
      beats_per_shot,
      text: vibe === 'none' ? '' : list[i % list.length],
      caption: meta.caption,
      hashtags: meta.hashtags,
      params: paramParts.join(' · '),
      shots,
      video_url: null,
      thumbnail_url: null,
      status: 'ready',
      corrected: false,
    };
  });
}

export async function mockRunInsights(variant, file) {
  await sleep(950);
  const clipDuration = Math.max(8, Math.round((variant.hook?.end || 78) - (variant.hook?.start || 62)));
  const metrics = {
    file: file ? file.name : 'tiktok_studio_sample.png',
    views: 18420,
    avg_watch: 4.3,
    completion: 19,
    drop_at_2s: 38,
    retention: [
      [0, 100],
      [1, 82],
      [2, 62],
      [Math.round(clipDuration * 0.25), 55],
      [Math.round(clipDuration * 0.4), 50],
      [Math.round(clipDuration * 0.6), 44],
      [Math.round(clipDuration * 0.8), 39],
      [clipDuration, 32],
    ],
    traffic_sources: [
      { source: 'For You', pct: 84 },
      { source: 'Sound page', pct: 9 },
      { source: 'Profile', pct: 5 },
      { source: 'Search', pct: 2 },
    ],
  };

  await sleep(650);
  const words = (variant.text || '').trim().split(/\s+/).filter(Boolean).length;
  const nextScale = variant.first_shot === 'close_up' ? 'close_up' : 'close_up';
  const nextBeats = variant.beats_per_shot === 4 ? 2 : variant.beats_per_shot;
  const diagnosis = {
    problems: [
      `Retenția scade rapid până la secunda 2 (−${metrics.drop_at_2s}%): primul cadru este ${SCALE_RO[variant.first_shot] || variant.first_shot} și nu fixează suficient atenția.`,
      `Textul de pe ecran are ${words} cuvinte — peste pragul optim de citire instantă în primele 1,5 secunde.`,
      'După secunda 4 curba se stabilizează: sincronizarea pe audio de studio și ritmul tăieturilor rețin publicul.',
    ],
    next: {
      first_shot: nextScale,
      max_words: 5,
      beats_per_shot: nextBeats,
      hook_id: variant.hook?.id || 'h1',
    },
  };

  return { metrics, diagnosis };
}

export async function mockCorrectedVariant(project, variant, next, index) {
  await sleep(900);
  const maxWords = next.max_words || 5;
  const baseText = (variant.text || 'POV: ai prins refrenul ăsta live').trim();
  const shortText = baseText.split(/\s+/).slice(0, maxWords).join(' ');
  const first_shot = next.first_shot || 'close_up';
  const beats_per_shot = next.beats_per_shot || variant.beats_per_shot || 2;
  const sourceLabel = variant.is_raw_clip ? variant.name : (variant.id || 'V1').toUpperCase();

  return {
    ...variant,
    is_raw_clip: false,
    id: `v${index}`,
    name: `V${index} · corectată din ${sourceLabel}`,
    first_shot,
    beats_per_shot,
    text: shortText,
    params: `shot 1: ${SCALE_RO[first_shot]} · text ≤ ${maxWords} cuvinte · tăieturi ${RHYTHM_RO[beats_per_shot]}`,
    shots: buildLocalPlan(project, variant.hook, { beatsPerShot: beats_per_shot, firstShot: first_shot, seed: index + 11 }),
    video_url: null,
    status: 'ready',
    corrected: true,
  };
}
