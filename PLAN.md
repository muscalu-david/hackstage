# Planul de bătaie: DropLoop @ HACKSTAGE (12–13 dec 2026)

## Obiectivul

Intrăm în cei 11 finaliști, apoi câștigăm pe Impact (30%) și Funcționalitate (25%).

Juriul alege finaliștii **în timpul build-ului**, deci sâmbătă la 17:00 trebuie să avem un demo cap-coadă care merge în UI. Tot ce vine după e bonus.

## Ce construim (în ordinea priorității)

| # | Bucată | Statut | De ce |
|---|---|---|---|
| 1 | Upload master + clipuri → hook detectat → clipuri aliniate → video 9:16 pe beat, cu audio de studio + text | **OBLIGATORIU** | Asta e produsul. Fără el nu avem nimic. |
| 2 | Comparație clip brut vs. rezultat, unul lângă altul | **OBLIGATORIU** | Momentul „wow” din demo. Costă o oră. |
| 3 | 3–5 variante creative + text localizat (RO/EN/ES) | Important | Arată scara. Ieftin, odată ce merge #1. |
| 4 | Screenshot TikTok Studio → diagnostic → variantă corectată | Important | Închide bucla. Diferențiatorul. |
| 5 | Clasificarea clipurilor (live / crowd / backstage) cu vision | Bonus | Tăieturi mai bune. |
| 6 | 10 variante, reframe inteligent pe persoană | Bonus | Doar dacă rămâne timp. |

Cut-ul se face fără milă: dacă la 15:00 #1 nu merge, toată echipa trece pe #1.

## Roluri (4 oameni; la 2–3 se comasează A+B și C+D)

| Rol | Deține | Livrează până la 13:00 |
|---|---|---|
| **A: Audio** | `audio/` (beats, hooks, lyrics, align) | Hook-ul și alinierea pe un clip real, cu scor de încredere |
| **B: Edit & Render** | `ingest/`, `edit/planner.py`, `render/` | EditPlan fix (hardcodat) → mp4 9:16 cu masterul ca audio |
| **C: Frontend** | `frontend/`, `api/` | Upload + polling + player, pe date mock |
| **D: LLM, Insights & Pitch** | `llm/`, `edit/captions.py`, `insights/`, `docs/` | Screenshot → `VideoMetrics` JSON; captions localizate; draftul de pitch |

Contractele din `models.py` se scriu **împreună**, în primele 30 de minute. După aia fiecare lucrează pe date mock până se leagă bucățile.

## Cronologia

### Până pe 11 dec (fără cod, doar pregătire)
- [ ] **Întrebări pentru organizatori, azi:**
  1. Primim pentru Jackpot un pachet de materiale (master, stems, clipuri live/crowd/backstage)? În ce format?
  2. Sala e deschisă non-stop sau se închide la 22:00 (Art. 12.5)? Avem voie să lucrăm de acasă peste noapte?
  3. Avem voie să publicăm 2–3 variante pe un cont TikTok de test sâmbătă, ca să arătăm analytics reale duminică?
  4. Ne pot da un screenshot TikTok Studio real al unui clip existent al artistului?
- [ ] Unelte instalate pe toate laptopurile: Node 22, VS Code + Claude Code, plus:
  ```powershell
  winget install Gyan.FFmpeg      # ffmpeg + ffprobe în PATH
  winget install astral-sh.uv     # manager Python
  ant auth login                  # sau ANTHROPIC_API_KEY în backend/.env
  ```
- [ ] Research în notebook-uri de aruncat, **care nu intră în repo**: librosa beat tracking, chroma + `librosa.sequence.dtw(subseq=True)`, faster-whisper pe CPU (viteză?), filtre ffmpeg (`crop`, `scale`, `drawtext`, `concat`).
- [ ] Footage de test filmat de noi (telefon la o piesă cântată live în cameră) pentru exersarea alinierii. Nu intră în demo.
- [ ] Draftul de pitch în `docs/PITCH.md`, plus răspunsuri la „de ce nu CapCut / Opus Clip?”.
- [ ] Un screenshot TikTok Studio de pe contul unui membru, ca test pentru parser.

### Sâmbătă, 12 dec
| Ora | Ce | Checkpoint |
|---|---|---|
| 08:00–09:30 | Check-in, setup, verificăm internetul și puterea | Toate laptopurile rulează `ffmpeg -version` și `uv --version` |
| 10:00–10:30 | `git init`, bootstrap (pyproject, vite), **`models.py` împreună** | Repo-ul pe GitHub, toți au clonat |
| 10:30–13:00 | Lucru în paralel, pe mock-uri | Fiecare rol își livrează bucata (tabelul de mai sus) |
| **13:00** | **Integrare 1:** CLI cap-coadă, oricât de urât | `droploop analyze` + `render` scot un mp4 |
| 13:00–14:00 | Prânz + fix pe ce s-a stricat la integrare | |
| 14:00 | (dacă e voie) Publicăm 2–3 variante pe contul de test | Pornește ceasul pentru datele de duminică |
| 14:00–17:00 | Calitate: alinierea (lip-sync), tăieturi pe downbeat, text UGC, UI legat de API | |
| **17:00** | **Integrare 2: demo în UI** de la upload la video | Îl arătăm juriului dacă trece pe la noi |
| 17:00–20:00 | Variante + localizare (#3), insights (#4) | |
| 20:00–21:30 | **Freeze pe nucleu.** Repetăm demo-ul, randăm variantele de rezervă (`scripts/render_demo.ps1`) | Video de rezervă al demo-ului înregistrat |
| 21:30–22:00 | Push, backup pe stick/cloud, laptopurile acasă | |

### Noaptea (doar dacă e permis)
Polish, bug-uri, `docs/AI_USAGE.md` și pitch. **Fără feature-uri noi după 23:00.**

### Duminică, 13 dec
| Ora | Ce |
|---|---|
| 09:00–09:45 | Screenshot TikTok Studio cu datele de peste noapte → rulăm insights pe date reale. Run complet de verificare. |
| 09:45–10:15 | Înregistrăm video-ul demo (rezervă), finalizăm `AI_USAGE.md` și README |
| **10:15** | **Predăm** (fereastra e 10:00–11:00; nu riscăm ultimul minut). Repo public sau acces pentru juriu. |
| 10:15–11:00 | Repetăm pitch-ul de 4 min și Q&A de 3 min, de cel puțin 3 ori, cu cronometru |
| 11:00+ | Demo live |

## Demo (4 minute)

1. **0:00–0:30, problema.** Labelurile au ore de footage de concert pe care nu-l folosește nimeni. Pe TikTok câștigă volumul și autenticitatea, iar videourile generate cu AI („AI slop”) nu sunt autentice.
2. **0:30–2:00, live.** Tragem în UI masterul și ~10 clipuri brute. Arătăm hook-ul găsit, clipurile aliniate pe timeline și apoi **VideoCompare**: clipul brut cu urletele mulțimii, lângă rezultatul pe audio de studio sincronizat.
3. **2:00–2:45, scara.** Grila de variante, text în RO/EN/ES, „un concert → 50 de clipuri”.
4. **2:45–3:30, bucla.** Screenshot real din TikTok Studio → diagnostic („retenția cade la secunda 2, primul cadru e slab”) → varianta corectată, generată pe loc.
5. **3:30–4:00, impactul.** Ore de editare economisite per concert, aplicabil acum pe arhiva Global Records, footage real, fără deepfake.

Regula: tot ce arătăm live trebuie să fi rulat de 3 ori la rând fără eroare. Dacă un pas e lent, pornește de la un proiect pre-analizat (cache), iar randarea live rămâne o singură variantă.

## Riscuri și plan B

| Risc | Plan B |
|---|---|
| Lip-sync-ul are drift pe clipurile live | Shot-uri de 1–2 beat-uri, aliniate separat; clipurile cu încredere mică devin B-roll fără lip-sync |
| Nu primim materiale de la organizator | Material cu licență liberă (muzică royalty-free) + footage filmat de noi; o spunem deschis în pitch |
| faster-whisper e prea lent pe CPU | Model `base`/`small`, doar pe master (o singură dată), cache |
| Randarea e lentă | Preset `veryfast`, 720x1280 pentru preview și 1080x1920 doar la export; variantele de rezervă sunt pre-randate |
| API-ul Claude pică sau face rate limit | Cache pe răspunsuri; captions și diagnostic de rezervă salvate în `data/` |
| Internetul din sală e slab | Fără dependențe de rețea în nucleu (#1); doar #3–#5 folosesc API-ul |
| Nu avem voie să publicăm pe TikTok | Screenshot-ul real primit de la label sau de pe contul unui membru |

## Ce spunem juriului (pregătit în `docs/PITCH.md`)
- **„De ce nu CapCut / Opus Clip?”** Ele editează un singur video. DropLoop înțelege piesa: găsește hook-ul pe master, sincronizează zeci de surse diferite pe audio de studio, lucrează pe tot catalogul și învață din date.
- **„Nu e tot AI slop?”** Nu. Fiecare cadru e footage real al artistului. AI-ul doar alege, sincronizează și testează.
- **„Shadowban, conținut duplicat?”** Variantele sunt creativ diferite (alt hook, alt prim cadru, alt text, alt segment), cum e A/B testing-ul din ads. Nu încercăm să păcălim algoritmul.
- **„Cum ajungeți la datele TikTok?”** Accesul la API-ul TikTok e restricționat, așa că citim screenshot-uri din TikTok Studio: zero integrare, merge din prima zi pentru orice label.
