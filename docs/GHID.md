# DropLoop: ghidul complet pentru HACKSTAGE (12–13 dec 2026)

Tot ce am stabilit, într-un singur loc, în ordinea în care îl facem. Sâmbătă citiți de sus în jos și bifați.

**Mockup UI:** https://claude.ai/artifact/H1d5PG4xZeeBp6TBoLoWSP
**Reguli pentru Claude Code:** [../CLAUDE.md](../CLAUDE.md) · **Planul scurt:** [../PLAN.md](../PLAN.md)

---

## 1. Ideea, într-o frază

Din arhiva reală a unui artist (master de studio + clipuri live, din mulțime și backstage) scoatem automat videouri TikTok/Reels 9:16, sincronizate pe piesa de studio și tăiate pe beat. Apoi citim cifrele din TikTok Studio și generăm variante mai bune.

**Pitch-ul într-o frază:** „Din arhiva de concert a unui artist scoatem automat zeci de TikTok-uri autentice, sincronizate pe piesa de studio, și învățăm din cifre care funcționează.”

**De ce câștigăm:**
- Organizatorul (Global Records) e exact clientul nostru, iar CEO-ul lui e în juriu.
- Challenge-ul Jackpot cere fix asta: „UGC-style videos for artists and their songs, made automatically for TikTok and Instagram”.
- Footage real, nu „AI slop”. Celelalte echipe vor genera probabil video cu AI.

## 2. Cum se jurizează

| Criteriu | Pondere | Ce facem pentru el |
|---|---|---|
| Impact | 30% | „1 concert → 50 de clipuri”, ore de editare economisite, reach pe tot catalogul |
| Funcționalitate | 25% | Demo live care merge sigur; nucleul gata **sâmbătă la 17:00** |
| Originalitate | 20% | Sincronizare live → studio + bucla de feedback din TikTok Studio |
| Aplicabilitate | 15% | Labelul are deja arhivele; fără integrări, fără API TikTok |
| Prezentare | 10% | Pitch de 4 min repetat de 3 ori, cu clipul brut lângă rezultat |

- **Finaliștii (maximum 11) se aleg în timpul build-ului.** Juriul trece pe la echipe sâmbătă, deci trebuie să avem ceva care merge devreme.
- Finaliștii au 4 minute de prezentare și 3 minute de întrebări.
- Notele sunt de la 1 la 4. Sub media 2,5 nu se dă premiu.

## 3. Regulile care ne afectează direct

- **Art. 5.2: fără cod scris înainte de eveniment.** Avem voie cu idei și research. Repo-ul are acum doar structură goală și documente. `git init` se face sâmbătă la 10:00.
- **Art. 5.2: la predare listăm** toate uneltele AI, librăriile și dataset-urile, plus ce parte e făcută cu AI. Le notăm în `docs/AI_USAGE.md` pe parcurs, nu la final.
- **Art. 9.1: doar materialele de la organizator.** Nu luăm muzică sau footage de pe net.
- **Art. 9.2: fără deepfake** (voce, față sau imagine generată a unei persoane reale). Localizarea înseamnă doar text. Conținutul editat cu AI e etichetat („AI-assisted edit”).
- **Art. 9.5: fără date personale reale.** Scoatem GPS-ul din metadate și nu facem recunoaștere facială.
- **Art. 12.5:** sala se închide la 22:00 și se redeschide la 09:00. Nu lăsăm laptopurile acolo.
- **Predarea:** duminică între 10:00 și 11:00. Link la repo + demo. Ce vine după 11:00 nu se jurizează.

## 4. Până pe 11 dec: pregătire (fără cod)

### Întrebări pentru organizatori (azi)
- [ ] Primim pentru Jackpot un pachet de materiale (master, stems, clipuri live/crowd/backstage)? În ce format?
- [ ] Sala e deschisă non-stop sau se închide la 22:00? Avem voie să lucrăm de acasă peste noapte?
- [ ] Avem voie să publicăm 2–3 variante pe un cont TikTok de test sâmbătă, ca să arătăm cifre reale duminică?
- [ ] Ne pot da un screenshot real din TikTok Studio pentru un clip existent al artistului?

### Unelte, pe toate laptopurile
```powershell
winget install Gyan.FFmpeg      # ffmpeg + ffprobe
winget install astral-sh.uv     # manager Python
ant auth login                  # sau ANTHROPIC_API_KEY în backend/.env
ffmpeg -filters | findstr zscale   # trebuie să apară (necesar pentru HDR)
```
- [ ] Node 22, VS Code + Claude Code
- [ ] `ffmpeg -version`, `uv --version`, `node --version` merg peste tot

### Research (în notebook-uri de aruncat, care NU intră în repo)
- [ ] librosa: `beat_track`, `chroma_cens`, `sequence.dtw(subseq=True)`, `segment.recurrence_matrix`
- [ ] faster-whisper pe CPU: cât durează o piesă de 3 min cu modelul `small`?
- [ ] Filmăm 2–3 clipuri cu telefoanele (iPhone + Android, vertical și orizontal, cu o boxă care cântă) și rulăm `ffprobe` pe ele: vedem rotația, HDR-ul și `start_time`
- [ ] Testăm conversia HDR → SDR pe un clip de iPhone
- [ ] Măsurăm cât durează transcodarea unui clip de 30 s pe fiecare laptop, ca să știm ce laptop randează
- [ ] Facem un screenshot din TikTok Studio de pe contul unuia dintre noi, ca test

### Pitch
- [ ] Draftul în `docs/PITCH.md` (structura e la secțiunea 14)

## 5. Echipa și rolurile

| Rol | Deține | Livrează până la 13:00 |
|---|---|---|
| **A: Audio** | `audio/`: beats, hooks, lyrics, align | Hook + alinierea pe un clip real, cu scor de încredere |
| **B: Ingest, Edit & Render** | `ingest/`, `edit/planner.py`, `render/` | Plan de montaj fix → mp4 9:16 cu masterul ca audio |
| **C: Frontend** | `frontend/`, `api/` | Upload + polling + player, pe date mock |
| **D: LLM, Insights & Pitch** | `llm/`, `edit/captions.py`, `insights/`, `docs/` | Screenshot → JSON cu cifre; text localizat; draftul de pitch |

La 2–3 oameni: A+B și C+D lucrează împreună.

## 6. Sâmbătă, 10:00: pornirea

1. `git init`, repo pe GitHub, toată lumea clonează.
2. Îi cerem lui Claude Code bootstrap-ul descris în CLAUDE.md: `pyproject.toml`, frontend Vite (JavaScript, nu TypeScript), `.env.example`, `scripts/dev.ps1`.
3. `uv sync` în `backend/`, `npm install` în `frontend/`.
4. **Scriem împreună contractele din `backend/droploop/models.py`** (30 de minute, toată echipa la un ecran):
   - `Clip`, `ClipKind`, `Master`
   - `Alignment` (clip_id, clip_start, master_start, duration, confidence)
   - `BeatGrid`, `Hook` (start, end, score, reason, lyrics)
   - `Shot`, `EditPlan`, `Variant`
   - `VideoMetrics`, `Diagnosis`
   - `Project`, `JobStatus`
5. Oglindim structurile în `frontend/src/types.js` (comentarii JSDoc).
6. De acum, fiecare lucrează pe partea lui, cu date mock până se leagă bucățile.

**Regula de aur:** timpul e mereu în secunde (`float`) pe axa masterului.

---

## 7. Pasul 1: Ingest (rolul B)

**Scopul:** din fișiere haotice (iPhone, Android, HDR, verticale, orizontale, cu sau fără sunet) facem fișiere uniforme și metadate curate. Restul pipeline-ului nu mai trebuie să se ocupe de formate.

```
upload/folder → 0. intake → 1. probe → 2. normalizare (mezz.mp4)
                                          ├─ 3. audio.wav
                                          ├─ 4. keyframes
                                          └─ 5. clasificare (Claude) → project.json
```

### 7.0 Intake
- Două căi: **upload din UI** (scriem fișierul pe disc în bucăți de 1 MB, nu îl citim tot în memorie) și **import din folder** (CLI sau butonul „Load sample project”; pentru demo e mai sigur).
- **ID-ul clipului = hash** (SHA-256 pe primii 4 MB + ultimii 4 MB + mărimea fișierului). Pe disc salvăm `input/<hash>.<ext>`; numele original îl păstrăm doar pentru afișare. Așa evităm problemele cu diacritice și spații pe Windows.
- Extensii acceptate: clipuri `.mp4 .mov .m4v .webm`, master `.wav .mp3 .flac .m4a .aiff`.

### 7.1 Probe (`ingest/probe.py`)
```powershell
ffprobe -v error -print_format json -show_format -show_streams input.mov
```
| Ce | Unde e în JSON | Capcana |
|---|---|---|
| Durata | `format.duration` | Sub 1 s ignorăm clipul; între 1 și 2 s e doar B-roll |
| Rotația | `side_data_list[].rotation` sau `tags.rotate` | Dacă \|rotație\| e 90/270, inversăm lățimea cu înălțimea |
| VFR | `r_frame_rate` ≠ `avg_frame_rate` | Telefoanele filmează cu frame rate variabil |
| HDR | `color_transfer` = `arib-std-b67` sau `smpte2084` | Fără conversie, culorile ies gri |
| Are audio | există stream audio | Fără audio, clipul e doar B-roll |
| Data filmării | `format.tags.creation_time` | Ordine cronologică pentru backstage |
| GPS | `com.apple.quicktime.location.ISO6709` | **NU îl salvăm** |

### 7.2 Normalizarea → `mezz.mp4` (decizia cea mai importantă)
Fiecare clip e transcodat o singură dată. Audio-ul, keyframes-urile, randarea și playerul din UI pleacă toate din mezz.
```powershell
ffmpeg -v error -y -i input.mov -map 0:v:0 -map "0:a:0?" `
  -vf "[tonemap dacă e HDR],scale='if(gt(iw,ih),min(iw,1920),-2)':'if(gt(iw,ih),-2,min(ih,1920))',fps=30,format=yuv420p" `
  -c:v libx264 -preset veryfast -crf 20 -g 15 -keyint_min 15 -sc_threshold 0 `
  -c:a aac -b:a 192k -ar 48000 -ac 2 -map_metadata -1 -movflags +faststart cache/<hash>/mezz.mp4
```
- `0:a:0?` face audio-ul opțional. Rotația se aplică automat. Latura lungă e de maximum 1920. `fps=30` rezolvă VFR-ul.
- `-g 15` pune un keyframe la fiecare 0,5 s, ca tăierea la randare să fie rapidă și precisă. `faststart` lasă browserul să pornească fișierul imediat. `-map_metadata -1` scoate GPS-ul.
- **Tonemap pentru HDR** (pus la începutul lanțului de filtre):
  `zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv`

### 7.3 Audio (`ingest/extract_audio.py`)
- **Clipuri: extragem audio din mezz, nu din original**, ca audio și video să aibă aceeași axă de timp (altfel lip-sync-ul are o eroare constantă de 20–50 ms):
  ```powershell
  ffmpeg -v error -y -i mezz.mp4 -map 0:a:0 -ac 1 -ar 22050 -c:a pcm_s16le audio.wav
  ```
  Verificăm cu ffprobe că ambele stream-uri din mezz au `start_time ≈ 0`. Dacă nu, salvăm diferența în `Clip.av_offset`.
- **Masterul e decodat o singură dată**, în două WAV-uri: `analysis.wav` (mono, 22 050 Hz) pentru analiză și `render.wav` (stereo, 48 000 Hz) pentru randare. Motivul: MP3/AAC au întârziere la început, iar decodoare diferite o tratează diferit.
- Tot aici calculăm **forma de undă pentru UI** (`peaks`): maximul absolut pe ~2000 de intervale.

### 7.4 Keyframes
3 cadre per clip, la 15%, 50% și 85% din durată, cu latura lungă de 768 px:
```powershell
ffmpeg -v error -y -ss 4.2 -i mezz.mp4 -frames:v 1 -vf "scale='if(gt(iw,ih),768,-2)':'if(gt(iw,ih),-2,768)'" -q:v 3 kf_1.jpg
```
Cadrul din mijloc e thumbnail-ul din UI. Îl trimitem imediat ce e gata, ca clipurile să apară unul câte unul.

### 7.5 Clasificarea (`ingest/classify.py`)
- Un apel Claude per clip, 5 în paralel, cu efort `low`. Trimitem cele 3 cadre + durata, orientarea și dacă are audio.
- Primim: `kind` (live_stage / crowd / backstage / other), `shot_scale` (close_up / medium / wide), `performer_visible`, `quality` (1–5), `issues` (dark, blurry, obstructed, overexposed) și `description` (max 15 cuvinte).
- **Nu cerem identificarea nimănui.** Întrebăm doar „se vede artistul pe scenă?”.
- **Plan B fără internet:** clip aliniat cu încredere mare → `live_stage`; numele conține „backstage” → `backstage`; altfel → `crowd`.

### 7.6 Cache și erori
- Fiecare pas verifică dacă rezultatul lui există deja în `cache/<hash>/` și sare peste dacă da.
- **Scriere atomică:** scriem în `.tmp`, apoi redenumim. Un fișier scris pe jumătate nu trebuie să arate ca un cache valid.
- Fiecare clip are `try/except` propriu: un clip corupt e marcat `failed`, restul merg mai departe.
- 3–4 procese ffmpeg în paralel, 5 apeluri Claude în paralel. Progresul (`ingest: 7/20`) se scrie în `project.json`.

### 7.7 Ordinea de lucru
| # | Ce | Timp | Deblochează |
|---|---|---|---|
| 1 | `probe.py` + modelul `Clip` | 30 min | tot restul |
| 2 | Masterul → analysis.wav + render.wav | 15 min | **rolul A** |
| 3 | Normalizarea mezz + audio din mezz | 45 min | alinierea pe clipuri reale |
| 4 | Keyframes + thumbnail | 15 min | UI-ul |
| 5 | Tonemap HDR + `av_offset` | 30 min | culori corecte, lip-sync corect |
| 6 | `classify.py` | 45 min | planner-ul |
| 7 | Cache atomic, paralelism, progres | 30 min | demo-ul |

**Pașii 1–3 trebuie gata până la ~11:30.**

---

## 8. Pasul 2: Analiza piesei (rolul A)

### Beat-uri (`audio/beats.py`)
- `librosa.beat.beat_track` pe `analysis.wav` ne dă tempo-ul și beat-urile.
- **Începutul fiecărei măsuri** (librosa nu îl dă): încercăm cele 4 variante posibile și o alegem pe cea cu cele mai puternice atacuri pe beat-ul 1. Tăieturile pe începutul de măsură se simt „pe muzică”.

### Hook (`audio/hooks.py`)
1. Calculăm chroma și matricea de auto-similaritate (`librosa.segment.recurrence_matrix`). Refrenul e partea care se repetă cel mai mult.
2. Adăugăm energia (RMS): refrenul e de obicei mai tare.
3. Alegem ferestre de ~15 s care încep pe o măsură (8 măsuri la 120 BPM înseamnă 16 s).
4. Îi dăm lui Claude top 3 candidați, cu versurile lor. Claude alege și explică de ce.
5. **Plasa de siguranță:** în UI, hook-ul se poate muta de mână.

### Versuri (`audio/lyrics.py`)
- faster-whisper cu `word_timestamps=True`, doar pe master, o singură dată, cu cache. Modelul `small` pe CPU merge în 1–2 minute.

---

## 9. Pasul 3: Alinierea live → studio (rolul A, partea grea)

1. **Poziționarea grosieră:** chroma CENS pe clip și pe master, apoi `librosa.sequence.dtw(subseq=True)` găsește unde „intră” clipul în master. Chroma ignoră diferența de sunet dintre live și studio.
2. **Ajustarea fină, per shot** (1–2 beat-uri): cross-correlation pe atacurile sunetului într-o fereastră de ±100 ms. Ținta e o eroare sub 50 ms, unde lip-sync-ul nu se mai vede.
3. **Nu întindem o aliniere pe 15 secunde:** tempo-ul live se abate de la cel de studio. Fiecare shot se aliniază separat.
4. **Scorul de încredere** compară cea mai bună potrivire cu următoarea. Sub `ALIGN_MIN_CONFIDENCE`, clipul devine B-roll.
5. **Refrenul apare de 3 ori și asta ne ajută:** versurile sunt identice, deci orice clip cu refrenul poate fi pus pe hook.
6. Dacă artistul a cântat într-o altă tonalitate, încercăm toate cele 12 rotiri ale chroma (e ieftin).
7. **Testul de la început, fără material real:** luăm o bucată din master, o întindem cu 3%, adăugăm zgomot și verificăm că alinierea găsește offset-ul corect.

---

## 10. Pasul 4: Montaj (rolul B)

### Planner (`edit/planner.py`): algoritm greedy, fără AI
- Fereastra hook-ului se împarte în sloturi pe beat-uri (implicit 2 beat-uri).
- Pentru fiecare slot: un clip aliniat care acoperă momentul respectiv (lip-sync); dacă nu există, B-roll (mulțime, backstage).
- Reguli:
  - **primul shot e cel mai puternic**, fiindcă primele 2 secunde decid dacă omul dă swipe;
  - nu folosim același clip de două ori la rând;
  - alternăm cadre largi cu prim-planuri;
  - clipurile cu calitate slabă ies primele.

### Variante (`edit/variants.py`)
- Parametrii care variază: hook-ul (#1–#3), primul shot, ritmul tăieturilor (beat / 2 beat-uri / măsură), stilul textului, limba.
- Alegem N combinații **cât mai diferite între ele**, pentru A/B testing creativ. Nu e un „anti-shadowban”.

---

## 11. Pasul 5: Text, format vertical, randare (rolurile B + D)

### Text (`edit/captions.py`)
- Claude scrie hook-uri în stil UGC („POV: ai prins refrenul ăsta live”) și le localizează (RO/EN/ES). Primim JSON cu text, descriere și hashtag-uri pe fiecare limbă.
- **Textul îl facem PNG cu Pillow** și îl suprapunem, în loc de `drawtext` din ffmpeg. Pe Windows, fonturile și diacriticele în `drawtext` sunt un chin. *(Pillow e o dependență nouă: o confirmăm.)*
- Textul stă în zona de sus–mijloc, pentru că interfața TikTok acoperă partea de jos și dreapta.

### Format 9:16 (`edit/reframe.py`)
- Clipurile verticale rămân cum sunt.
- Pe cele orizontale le punem **implicit pe fundal blurat** (arată nativ TikTok și nu poate da greș).
- Crop-ul inteligent pe artist e bonus, doar dacă rămâne timp.

### Randare (`render/`)
1. Fiecare shot îl randăm separat într-un fișier intermediar identic ca format: 30 fps, 1080×1920, H.264.
2. Le lipim cu concat.
3. Punem bucata din `render.wav` (studio) ca audio, cu fade de 0,1 s la capete.
4. Suprapunem textul (PNG) și eticheta „AI-assisted edit”.
- **Capcana:** calculăm cadrul fiecărei tăieturi din timpul absolut, nu adunând durate rotunjite. Altfel imaginea iese din sincron cu muzica.
- Preview la 720×1280 cu `veryfast`, export final la 1080×1920.
- Verificare: `ffprobe` pe rezultat arată 1080×1920, durata ≈ lungimea hook-ului și un stream audio.

---

## 12. Pasul 6: Insights, bucla închisă (rolul D)

1. **Screenshot → cifre** (`insights/screenshot.py`): Claude vision extrage vizualizările, timpul mediu, % care au văzut tot clipul, câteva puncte din curba de retenție (0 s, 1 s, 3 s, 50%, final) și sursele de trafic. Primim JSON structurat.
2. **Diagnosticul** (`insights/diagnose.py`) primește cifrele **plus planul de montaj al variantei**: ce era în primele 2 secunde, ce text, ce ritm. Efort `medium`.
3. **Cheia:** diagnosticul întoarce **parametri pe care îi consumă direct `variants.py`** (de exemplu „primul shot → prim-plan, text ≤ 5 cuvinte, ritm neschimbat”), nu doar un text de citit.
4. Butonul „Generează varianta corectată” randează varianta nouă. Bucla e reală.
- **Pentru demo:** dacă avem voie, publicăm 2–3 variante sâmbătă la 14:00 și duminică dimineața facem screenshot cu cifre reale. Altfel folosim un screenshot de la label sau de pe contul unuia dintre noi.

---

## 13. Pasul 7: Frontend (rolul C)

**Model vizual:** mockup-ul de la link-ul de sus. Fundal întunecat, accent coral `#FF5C39` pentru lip-sync, albastru `#6EA8FE` pentru B-roll, Space Grotesk la titluri, Inter la text.

| Componentă | Ce face |
|---|---|
| `UploadZone.jsx` | Drag & drop pentru master + clipuri, butonul „Load sample project”, lista de clipuri cu tip, mod și încredere |
| `HookTimeline.jsx` | Forma de undă (backend-ul trimite `peaks`, noi desenăm), cele 3 hook-uri candidate, clipurile aliniate ca bare, banda cu cele 16 shot-uri |
| `VideoCompare.jsx` | Clipul brut lângă rezultat, cu un buton care le pornește pe amândouă. **Momentul „wow” din demo.** |
| `VariantGrid.jsx` | Carduri 9:16 cu text, limbă, parametri, buton de descărcare |
| `InsightsPanel.jsx` | Upload screenshot → cifre → curba de retenție → diagnostic → „Generează varianta corectată” |
| `api/client.js` | Singurul loc cu apeluri HTTP; face polling la 2 s pe `project.json` |

**API-ul:**
- `POST /api/projects` (upload) → `project_id`
- `POST /api/projects/{id}/analyze` → pornește job-ul în fundal
- `GET /api/projects/{id}` → starea + progresul
- `POST /api/projects/{id}/render` (număr de variante, limbi)
- `GET /api/projects/{id}/variants`
- `POST /api/projects/{id}/insights` (screenshot) → diagnostic + variantă nouă
- `/files/...` → servește mp4-urile și jpg-urile din `data/`

---

## 14. Cronologia

### Sâmbătă, 12 dec
| Ora | Ce | Checkpoint |
|---|---|---|
| 08:00–09:30 | Check-in, setup, internet, prize | `ffmpeg`, `uv`, `node` merg pe toate laptopurile |
| 10:00–10:30 | `git init`, bootstrap, **`models.py` împreună** | Repo-ul pe GitHub |
| 10:30–13:00 | Lucru în paralel, pe mock-uri | Fiecare rol își livrează bucata (secțiunea 5) |
| **13:00** | **Integrare 1:** CLI cap-coadă, oricât de urât | `droploop analyze` + `render` scot un mp4 |
| 13:00–14:00 | Prânz + reparăm ce s-a stricat la integrare | |
| 14:00 | (dacă e voie) Publicăm 2–3 variante pe TikTok | Pornește ceasul pentru cifrele de duminică |
| 14:00–17:00 | Calitate: lip-sync, tăieturi pe măsură, text UGC, UI legat de API | |
| **17:00** | **Integrare 2: demo în UI**, de la upload la video | Îl arătăm juriului dacă trece pe la noi |
| 17:00–20:00 | Variante + localizare, insights | |
| 20:00–21:30 | **Înghețăm nucleul.** Repetăm demo-ul, randăm variantele de rezervă | Video de rezervă al demo-ului înregistrat |
| 21:30–22:00 | Push, backup pe stick/cloud, laptopurile acasă | |

**Noaptea (doar dacă e permis):** polish, bug-uri, `AI_USAGE.md`, pitch. **Fără feature-uri noi după 23:00.**

### Duminică, 13 dec
| Ora | Ce |
|---|---|
| 09:00–09:45 | Screenshot cu cifrele de peste noapte → insights pe date reale; un run complet de verificare |
| 09:45–10:15 | Înregistrăm video-ul de rezervă al demo-ului; terminăm `AI_USAGE.md` și README |
| **10:15** | **PREDĂM** (fereastra e 10:00–11:00); repo public sau acces pentru juriu |
| 10:15–11:00 | Repetăm pitch-ul + întrebările de 3 ori, cu cronometru |
| 11:00+ | Demo live |

**Regula de tăiere:** dacă la 15:00 nucleul (master + clipuri → mp4 sincronizat) nu merge, toată echipa trece pe el.

---

## 15. Demo-ul de 4 minute

1. **0:00–0:30, problema.** Labelurile au ore de footage de concert nefolosit. Pe TikTok câștigă volumul și autenticitatea, iar videourile generate cu AI nu sunt autentice.
2. **0:30–2:00, live.** Tragem masterul + ~10 clipuri brute. Arătăm hook-ul găsit și clipurile aliniate, apoi **clipul brut (cu urletele mulțimii) lângă rezultatul pe audio de studio**.
3. **2:00–2:45, scara.** Grila de variante, text în RO/EN/ES, „1 concert → 50 de clipuri”.
4. **2:45–3:30, bucla.** Screenshot real din TikTok Studio → diagnostic („retenția cade la secunda 2”) → varianta corectată, generată pe loc.
5. **3:30–4:00, impactul.** Ore de editare economisite, aplicabil acum pe arhiva Global Records, footage real, fără deepfake.

**Reguli pentru demo:**
- Tot ce arătăm live a mers de 3 ori la rând fără eroare.
- Pornim de la un proiect deja analizat (cache), iar live randăm o singură variantă.
- Video-ul de rezervă e deschis într-un tab.

## 16. Întrebările juriului

- **„De ce nu CapCut / Opus Clip?”** Ele editează un singur video. DropLoop înțelege piesa: găsește hook-ul pe master, sincronizează zeci de surse pe audio de studio, lucrează pe tot catalogul și învață din cifre.
- **„Nu e tot AI slop?”** Nu. Fiecare cadru e footage real al artistului. AI-ul doar alege, sincronizează și testează.
- **„Shadowban, conținut duplicat?”** Variantele sunt creativ diferite (alt hook, alt prim cadru, alt text, alt segment), ca A/B testing-ul din reclame. Nu păcălim algoritmul.
- **„Cum ajungeți la datele TikTok?”** Accesul la API-ul TikTok e restricționat, așa că citim screenshot-uri din TikTok Studio. Nu e nevoie de nicio integrare și merge din prima zi pentru orice label.
- **„Drepturile pe footage-ul fanilor?”** Folosim arhiva labelului. Fluxul de obținere a drepturilor pentru clipurile fanilor e un pas următor de produs.

## 17. Riscuri și plan B

| Risc | Plan B |
|---|---|
| Lip-sync-ul are drift | Shot-uri de 1–2 beat-uri aliniate separat; clipurile cu încredere mică devin B-roll |
| Nu primim materiale de la organizator | Muzică royalty-free + footage filmat de noi; o spunem deschis în pitch |
| Whisper e prea lent | Modelul `base`/`small`, doar pe master, cu cache |
| Randarea e lentă | Preview la 720p cu `veryfast`; variantele de rezervă pre-randate |
| API-ul Claude pică sau face rate limit | Cache pe răspunsuri; planul B de clasificare; captions și diagnostic de rezervă salvate |
| Internetul e slab | Nucleul nu depinde de rețea; doar textul, clasificarea și insights folosesc API-ul |
| Nu avem voie să publicăm pe TikTok | Screenshot de la label sau de pe contul unuia dintre noi |
| Clipurile HDR ies gri | Tonemap-ul din secțiunea 7.2; verificăm `zscale` înainte |

## 18. Decizii încă deschise
- [ ] Pillow pentru text (dependență nouă): da/nu
- [ ] Clipurile orizontale: fundal blurat implicit, crop inteligent doar ca bonus
- [ ] Câți suntem și cine ia ce rol (mai ales alinierea)
- [ ] Răspunsurile organizatorilor (secțiunea 4)
