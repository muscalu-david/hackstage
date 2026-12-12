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
    'așteaptă secundele în care intră refrenul',
    'POV: ai prins piesa asta live și n-ai mai lăsat telefonul jos',
    'sincer, merge mai tare așa sau varianta de studio?',
    'partea asta din piesă merită ascultată cu căștile la maxim',
    'dacă ai prins refrenul ăsta live, știi exact vibe-ul',
  ],
  EN: [
    'wait for the second this chorus drops',
    'POV: you caught this live and forgot to put your phone down',
    'honestly, live energy or studio version?',
    'the exact part of the track that gives goosebumps',
    'if you know this chorus, turn the volume all the way up',
  ],
  ES: [
    'espera el segundo exacto en que entra este coro',
    'POV: escuchaste esto en vivo y no pudiste dejar de grabar',
    '¿suena mejor en vivo o en estudio? te leo',
    'la parte exacta de la canción que pone la piel chinita',
    'si te sabes este coro, sube el volumen al máximo',
  ],
  TR: [
    'nakaratın girdiği o saniyeyi bekle',
    'POV: bu şarkıyı canlı yakaladın ve telefonu indiremedin',
    'dürüst ol, canlı hali mi stüdyo versiyonu mu?',
    'şarkının tüyleri diken diken eden o kısmı',
    'bu nakaratı biliyorsan sesi sonuna kadar aç',
  ],
};

const VIBE_TEXTS = {
  hype: {
    RO: [
      'așteaptă secundele în care rupe refrenul',
      'dă volumul la maxim înainte să intre drop-ul',
      'momentul ăla când toată energia explodează pe beat',
      'refrenul ăsta e făcut pentru 2 dimineața în mașină',
      'n-ai cum să stai nemișcat pe partea asta',
    ],
    EN: [
      'wait for the exact beat this chorus explodes',
      'turn the volume all the way up before the drop hits',
      'this chorus was made for 2am drives with windows down',
      'impossible not to move when this part kicks in',
      'the second the bass drops everything changes',
    ],
    ES: [
      'espera el golpe exacto donde explota este coro',
      'sube el volumen antes de que entre el drop',
      'este coro se hizo para manejar a las 2am',
      'imposible quedarse quieto cuando entra esta parte',
      'cuando pega este beat cambia toda la energía',
    ],
    TR: [
      'nakaratın patladığı o saniyeyi bekle',
      'drop girmeden sesi sonuna kadar aç',
      'bu nakarat gece 2 araba yolculuğu için yapılmış',
      'bu kısım girince yerinde durmak imkansız',
      'ritim düştüğü an tüm enerji değişiyor',
    ],
  },
  emotional: {
    RO: [
      'POV: asculți versul ăsta și îți amintești exact de cineva',
      'partea din piesă care doare puțin dar tot o dai pe repeat',
      'unele piese nu le asculți doar, le simți',
      'când versul ăsta te lovește la 1 noaptea pe drum spre casă',
      'spune-mi că nu doar mie îmi dă piele de găină refrenul ăsta',
    ],
    EN: [
      'POV: this lyric hits and one exact name pops in your head',
      'the part of the song that hurts a little but stays on repeat',
      'some tracks you don’t just listen to, you feel them',
      'hearing this chorus on the late ride home hits different',
      'tell me I’m not the only one getting chills on this line',
    ],
    ES: [
      'POV: escuchas este verso y piensas en alguien al instante',
      'la parte de la canción que duele un poco pero sigue en repeat',
      'hay canciones que no solo se escuchan, se sienten',
      'escuchar este coro camino a casa de madrugada pega distinto',
      'dime que no soy el único al que le da escalofríos esto',
    ],
    TR: [
      'POV: bu söz giriyor ve aklına direkt o kişi geliyor',
      'biraz acıtan ama yine de tekrar tekrar dinlenen o kısım',
      'bazı şarkılar sadece dinlenmez, hissedilir',
      'gece eve dönerken bu nakarat bambaşka vuruyor',
      'sadece benim mi tüylerim diken diken oluyor?',
    ],
  },
  debate: {
    RO: [
      'sincer, 1 la 10 cât dai la refrenul ăsta?',
      'merită scoasă oficial piesa asta sau mai lucrăm la ea?',
      'care vers ți-a rămas în cap din prima?',
      'merge mai bine live sau varianta de studio? zi sincer',
      'ar intra piesa asta în playlistul tău de mașină?',
    ],
    EN: [
      'be honest, 1 to 10 what are you rating this chorus?',
      'should we drop this track next or keep it in the vault?',
      'which line got stuck in your head first?',
      'honestly, raw footage vibe or clean studio video?',
      'would this make your late-night driving playlist?',
    ],
    ES: [
      'sé sincero, del 1 al 10 ¿cuánto le das a este coro?',
      '¿soltamos este tema ya o lo guardamos?',
      '¿qué verso se te quedó pegado a la primera?',
      '¿prefieres el vibe crudo o video de estudio?',
      '¿entraría esta canción en tu playlist de noche?',
    ],
    TR: [
      'dürüst ol, bu nakarata 10 üzerinden kaç verirsin?',
      'bu parçayı hemen çıkaralım mı yoksa bekletelim mi?',
      'ilk dinleyişte aklında hangi söz kaldı?',
      'canlı hissiyat mı stüdyo klibi mi daha iyi?',
      'gece playlistine girer mi sence?',
    ],
  },
  curiosity: {
    RO: [
      'rămâi până la secunda 4 să vezi cum intră refrenul',
      'nu credeam că se potrivește sunetul de studio așa bine pe clipul ăsta',
      'ce se întâmplă când pui master-ul oficial peste filmarea raw',
      'ascultă diferența exact când intră vocea pe refren',
      'nimeni nu se aștepta să sune așa pe filmarea asta',
    ],
    EN: [
      'stay until second 4 for the moment the chorus kicks in',
      'didn’t expect the studio master to lock onto this clip like that',
      'what happens when you sync the official track to raw footage',
      'listen closely right when the vocal drops into the chorus',
      'nobody expected this raw clip to match the studio mix this well',
    ],
    ES: [
      'quédate hasta el segundo 4 para ver cómo entra el coro',
      'no esperábamos que el master encajara así con este clip',
      'lo que pasa cuando sincronizas el audio oficial con video crudo',
      'escucha justo cuando entra la voz en el estribillo',
      'nadie esperaba que sonara así sobre esta toma',
    ],
    TR: [
      'nakaratın girdiği 4. saniyeye kadar bekle',
      'stüdyo sesinin bu klibe bu kadar oturacağını beklemiyorduk',
      'resmi sesi ham görüntüyle senkronlayınca olanlar',
      'vokalin nakarata girdiği anı dikkatle dinle',
      'kimse bu ham çekimin böyle durmasını beklemiyordu',
    ],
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
    audioMode = 'studio',
    rawAudioMix = 0,
    clipIds = null,
    pace = 'auto',
    vibe = 'auto',
  }
) {
  await sleep(750 + count * 180);
  const { hooks } = project.analysis;
  const scales = ['close_up', 'wide', 'medium'];
  const rhythms = [2, 1, 4];
  const paceMap = { fast: 1, balanced: 2, smooth: 4 };
  const filteredProject =
    clipIds && clipIds.length > 0
      ? { ...project, clips: (project.clips || []).filter((c) => clipIds.includes(c.id)) }
      : project;
  const audioLabel =
    audioMode === 'raw_drop'
      ? 'Intro Raw → Drop Studio'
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
    const hookLabel = hook.id === 'manual' ? 'Manual' : `Hook #${Math.max(1, hooks.indexOf(hook) + 1)}`;
    const paramParts = [
      `shot 1: ${SCALE_RO[first_shot]}`,
      `tăieturi ${RHYTHM_RO[beats_per_shot]}`,
      lipsyncOnly ? 'Lip-Sync pur' : '',
      audioLabel,
    ].filter(Boolean);

    return {
      id: `v${i + 1}`,
      name: `V${i + 1} · ${hookLabel}`,
      hook,
      lang,
      first_shot,
      beats_per_shot,
      text: list[i % list.length],
      caption: meta.caption,
      hashtags: meta.hashtags,
      params: paramParts.join(' · '),
      shots: buildLocalPlan(filteredProject, hook, {
        beatsPerShot: beats_per_shot,
        firstShot: first_shot,
        seed: i + 1,
      }),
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
