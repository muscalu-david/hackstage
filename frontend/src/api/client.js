// Backend fals: simulează ce va face API-ul real (ingest, analiză, variante, insights).
// Toate datele sunt de exemplu. Sâmbătă, funcțiile astea devin fetch-uri către /api.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function seeded(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export const SONG = { duration: 200, bpm: 120 };
export const BEAT = 60 / SONG.bpm;
export const BAR = BEAT * 4;
const CHORUSES = [[62, 78], [110, 126], [160, 176]];

const SAMPLE_CLIPS = [
  'IMG_4821.mov', 'IMG_4833.mov', 'VID_20261020_2214.mp4', 'IMG_4840.mov',
  'crowd_07.mp4', 'crowd_12.mp4', 'crowd_15.mp4', 'backstage_02.mov', 'backstage_05.mov',
];

function kindFromName(name, rnd) {
  const n = name.toLowerCase();
  if (n.includes('backstage')) return 'backstage';
  if (n.includes('crowd')) return 'crowd';
  return rnd() > 0.2 ? 'live_stage' : 'crowd';
}

export function createProject(files) {
  const videos = (files || []).filter((f) => f.type.startsWith('video/'));
  const audio = (files || []).find((f) => f.type.startsWith('audio/'));
  const clips = (videos.length ? videos : SAMPLE_CLIPS.map((name) => ({ name }))).map((f, i) => ({
    id: `c${i + 1}`,
    name: f.name,
    url: f instanceof File ? URL.createObjectURL(f) : null,
    status: 'pending',
  }));
  return {
    id: 'demo',
    title: '[ARTIST] — [PIESĂ] · Live [LOCAȚIE]',
    master: { name: audio ? audio.name : 'master_[piesa].wav', url: audio ? URL.createObjectURL(audio) : null },
    clips,
    analysis: null,
  };
}

export async function analyze(project, onProgress) {
  const rnd = seeded(42);
  const clips = [];
  for (let i = 0; i < project.clips.length; i++) {
    await sleep(220 + rnd() * 260);
    const c = project.clips[i];
    const kind = kindFromName(c.name, rnd);
    const conf = kind === 'live_stage' ? 0.7 + rnd() * 0.27 : kind === 'crowd' ? 0.25 + rnd() * 0.3 : null;
    const lip = conf != null && conf >= 0.6;
    const chorus = CHORUSES[Math.floor(rnd() * CHORUSES.length)];
    const start = chorus[0] - 4 + rnd() * 6;
    clips.push({
      ...c,
      status: 'ok',
      kind,
      shotScale: ['close_up', 'medium', 'wide'][Math.floor(rnd() * 3)],
      conf,
      lip,
      align: conf == null ? null : { start, end: start + 14 + rnd() * 10 },
    });
    onProgress({ done: i + 1, total: project.clips.length, clips: [...clips, ...project.clips.slice(i + 1)] });
  }
  await sleep(400);

  const peaks = [];
  for (let i = 0; i < 160; i++) {
    const t = (i / 160) * SONG.duration;
    const inCh = CHORUSES.some(([a, b]) => t >= a && t < b);
    const env = t < 8 ? 0.3 : inCh ? 1 : 0.55 + 0.15 * Math.sin(t / 9);
    peaks.push(env * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6))));
  }
  const hooks = [
    { id: 'h1', start: 62, end: 78, score: 0.91, reason: 'Prima apariție a refrenului, cea mai mare energie, conține titlul piesei.' },
    { id: 'h2', start: 110, end: 126, score: 0.84, reason: 'Al doilea refren; mulțimea cântă cel mai tare aici în clipurile live.' },
    { id: 'h3', start: 160, end: 176, score: 0.8, reason: 'Refrenul final, cu aranjament mai plin; bun pentru o variantă mai energică.' },
  ];
  return { ...project, clips, analysis: { ...SONG, peaks, hooks, lyrics: '[versul din refren, din transcrierea Whisper]' } };
}

// Planner greedy: sloturi pe beat-uri, lip-sync unde există clip aliniat, altfel B-roll.
export function buildPlan(project, hook, { beatsPerShot = 2, firstShot = 'close_up', seed = 1 } = {}) {
  const rnd = seeded(seed * 97 + Math.round(hook.start));
  const slot = BEAT * beatsPerShot;
  const n = Math.round((hook.end - hook.start) / slot);
  const lips = project.clips.filter((c) => c.lip);
  const brolls = project.clips.filter((c) => c.status === 'ok' && !c.lip);
  const shots = [];
  let prev = null;
  for (let i = 0; i < n; i++) {
    const t0 = hook.start + i * slot;
    let pool = lips.filter((c) => c.align && c.align.start <= t0 && c.align.end >= t0 + slot);
    if (i === 0) {
      const pref = project.clips.filter((c) => c.status === 'ok' && c.shotScale === firstShot);
      if (pref.length) pool = pref;
    }
    if (!pool.length || (i > 0 && rnd() < 0.3)) pool = brolls.length ? brolls : lips;
    let pick = pool[Math.floor(rnd() * pool.length)];
    if (pick && prev && pick.id === prev.id && pool.length > 1) pick = pool.find((c) => c.id !== prev.id);
    if (!pick) break;
    shots.push({ i, start: t0, end: t0 + slot, clipId: pick.id, clipName: pick.name, url: pick.url, lip: pick.lip });
    prev = pick;
  }
  return shots;
}

const TEXTS = {
  RO: ['POV: ai prins refrenul ăsta live', 'cine era acolo?', 'dă volumul la maxim', 'refrenul ăsta, live, e altceva'],
  EN: ['the crowd took over this chorus', 'turn the volume up', 'you had to be there', 'POV: front row for this chorus'],
  ES: ['nadie estaba listo para esto', 'sube el volumen', 'este coro en vivo es otra cosa', 'POV: primera fila'],
  TR: ['bu nakaratı canlı duymalısın', 'sesi aç', 'oradaydın mı?', 'POV: en önde'],
};
const SCALE_RO = { close_up: 'prim-plan', medium: 'plan mediu', wide: 'plan larg' };
const RHYTHM_RO = { 1: 'pe beat', 2: 'pe 2 beat-uri', 4: 'pe măsură' };

export async function generateVariants(project, { count, langs }) {
  await sleep(900 + count * 250);
  const { hooks } = project.analysis;
  const scales = ['close_up', 'wide', 'medium'];
  const rhythms = [2, 1, 4];
  return Array.from({ length: count }, (_, i) => {
    const hook = hooks[i % hooks.length];
    const lang = langs[i % langs.length];
    const firstShot = scales[i % scales.length];
    const beatsPerShot = rhythms[(i + Math.floor(i / 3)) % rhythms.length];
    const list = TEXTS[lang] || TEXTS.EN;
    return {
      id: `v${i + 1}`,
      name: `V${i + 1} · Hook #${hooks.indexOf(hook) + 1}`,
      hook, lang, firstShot, beatsPerShot,
      text: list[i % list.length],
      params: `shot 1: ${SCALE_RO[firstShot]} · tăieturi ${RHYTHM_RO[beatsPerShot]}`,
      shots: buildPlan(project, hook, { beatsPerShot, firstShot, seed: i + 1 }),
    };
  });
}

export async function readScreenshot(file) {
  await sleep(1400);
  return {
    file: file ? file.name : 'tiktok_studio.png',
    avgWatch: 4.1,
    completion: 18,
    dropAt2s: 38,
    retention: [[0, 100], [1, 82], [2, 62], [4, 55], [6, 50], [9, 45], [12, 40], [16, 34]],
  };
}

export async function diagnose(metrics, variant) {
  await sleep(1200);
  return {
    problems: [
      `Retenția cade brusc la secunda 2 (−${metrics.dropAt2s}%): primul cadru e ${SCALE_RO[variant.firstShot]}, prea puțin clar.`,
      `Textul are ${variant.text.split(' ').length} cuvinte: e greu de citit în primele 2 secunde.`,
      'După secunda 4 retenția se stabilizează: ritmul tăieturilor funcționează.',
    ],
    next: { firstShot: 'close_up', maxWords: 5, beatsPerShot: variant.beatsPerShot },
  };
}

export async function correctedVariant(project, variant, next, index) {
  await sleep(1300);
  const short = variant.text.split(' ').slice(0, next.maxWords).join(' ');
  return {
    ...variant,
    id: `v${index}`,
    name: `V${index} · corectată din ${variant.id.toUpperCase()}`,
    firstShot: next.firstShot,
    text: short,
    params: `shot 1: ${SCALE_RO[next.firstShot]} · text ≤ ${next.maxWords} cuvinte · tăieturi ${RHYTHM_RO[next.beatsPerShot]}`,
    shots: buildPlan(project, variant.hook, { beatsPerShot: next.beatsPerShot, firstShot: next.firstShot, seed: index }),
    corrected: true,
  };
}

export const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const KIND_RO = { live_stage: 'scenă', crowd: 'mulțime', backstage: 'backstage', other: 'altceva' };
