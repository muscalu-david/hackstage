# DropLoop

**Ecosistem B2C → B2B de producție și scalare automatizată de conținut UGC pentru industria muzicală.**

> **Propunerea de valoare:** Orice fan sau creator încarcă filmările brute din telefon și primește instant clipuri verticale 9:16 montate pe beat, cu sunet curat de studio (sau tranziții audio Raw - Studio). În schimb, platforma construiește o arhivă continuă de cadre reale, curate, sincronizate și cu drepturi de utilizare rezolvate din start, pe care echipele de marketing ale caselor de discuri le pot asambla și multiplica în campanii oficiale la costuri aproape de zero.

---

## 1. Problema dublă din piață

Industria muzicală se bazează pe volum, viteză și autenticitate în video scurt (TikTok, Instagram Reels, YouTube Shorts), dar se lovește simultan de două blocaje:

- La fiecare concert, festival sau lansare de piesă, mii de fani filmează cu telefonul, însă sunetul boxelor este distorsionat, obiectivul e blocat intermitent de mâini, iar editarea manuală cere timp și abilități tehnice.

- Echipele de promovare duc lipsă constantă de conținut autentic din public și de pe scenă, pierd zile întregi montând manual variante promoționale, iar materialele generate artificial („AI slop”) sunt respinse de audiență și riscă probleme de autenticitate și drepturi.

---

## 2. Soluția: Flywheel-ul B2C → B2B

**DropLoop** transformă fiecare fan într-un contributor de conținut pentru artistul preferat și rezolvă în același timp blocajul de producție al caselor de discuri:

```
  [ Fan / Creator ] ──► Încarcă filmări brute din telefon
         ▲                               │
         │                               ▼
  Primește instant               Motor AI DropLoop:
  variante 9:16 montate          • Detectare BPM, downbeats & refren/drop
  pe beat, cu sunet curat        • Sincronizare audio→video (Lip-Sync & Multi-Cam)
                                 • Eliminare cadre blocate & duplicate vizuale
                                 • Mix / Crossfade automat Raw - Master Studio
                                 • Texte native din audio masteruit + imagine
                                         │
                                         ▼
                          [ Artist Vault (B2B) ]
              Arhivă de cadre reale, curate & sincronizate,
              cu acord neexclusiv de utilizare la upload,
              gata de multiplicat în campanii oficiale
```

---

## 3. Ce face produsul astăzi (MVP funcțional)


- **Analiză muzicală & versuri pe master:** Detectare automată de BPM, grid de beat-uri și *downbeats*, identificarea celor mai puternice segmente de refren/drop, transcriere de versuri cu timpi pe cuvânt și rafinare multimodală direct pe audio-ul masteruit.
- **Aliniere & Lip-Sync de precizie:** Aliniere locală per segment (MFCC + onset strength) a filmărilor de telefon peste masterul de studio, rezistentă la zgomotul mulțimii și la drift-ul de tempo live.
- **Montaj Multi-Cam sincronizat:** Detectează automat ferestrele în care mai multe camere au filmat simultan din unghiuri diferite, elimină automat duplicatele vizuale și execută tăieturi editoriale pe măsuri muzicale, cu contrast de încadrare (*prim-plan ↔ plan larg*) și echilibrarea timpului fiecărui unghi.
- **Control audio flexibil (Raw ↔ Studio):**
  - *Studio pur* (100% master oficial sincronizat)
  - *Mix Studio + Raw* (master oficial + ambianță live reală, filtrată anti-bass-clash, doar pe cadrele sincronizate)
  - *Automatizare Crossfade Raw ↔ Studio* (bară interactivă cu direcție `Raw → Studio` sau `Studio → Raw`, moment de start și durată de crossfade configurabile)
- **Detecție automată a obstrucțiilor (Computer Vision):** Identifică și exclude cadrele în care o mână sau un deget acoperă obiectivul telefonului, plus clasificarea automată a scenelor (*scenă / mulțime / backstage*) și a încadrării.
- **Texte native localizate (RO / EN / ES / TR):** Generate direct din audio-ul masteruit, versurile verificate și cadrele video — fără clișee de reclamă, plus opțiune *Fără text* și control de stil (*Vers din piesă*, *Natural / Jurnal*, *Live / Concert*, *Întrebare scurtă*).
- **Buclă de feedback din analytics (Insights):** Citirea automată a capturilor din TikTok Studio (retenție la 2s, timp mediu de vizionare, rată de completare), diagnostic concret și generarea automată a unei variante corectate (alt prim cadru, alt ritm, text mai scurt).

---


## 4. Model de business & monetizare

DropLoop operează pe un model dual cu cost de achiziție redus:

- **B2B SaaS** Abonament recurent per catalog/echipă pentru acces la *Artist Vault* (arhiva de cadre reale, filtrate și sincronizate), campanii de tip *Artist Challenge*, motorul de multiplicare multi-variantă (1 → 10+ anti-shadowban) și optimizarea pe baza datelor de retenție.
- **B2C Freemium / Creator Pro:** Acces gratuit pentru fanii care creează clipuri pe catalogul oficial (alimentând ecosistemul); abonament *Creator Pro* pentru creatori și artiști independenți care doresc procesare prioritară și export pe propriile piese.

---

## 5. Plan de evoluție 

### Faza 1 — Lansare MVP Web & Campanii pe Single
- **Portal B2C Mobile-First (PWA):** Flux simplificat în 3 pași (*Alege piesa din catalog → Încarcă 1–3 filmări brute → Descarcă variantele 9:16*), fără instalare din magazinul de aplicații.
- **Licensing by Design & Brand Safety:** Acord explicit de utilizare neexclusivă integrat la upload și extinderea modulului Computer Vision pentru filtrarea automată a cadrelor nepotrivite înainte de intrarea în *Artist Vault*.


### Faza 2 — Gamificare, Retenție B2C & Scalare Cloud *
- **Bucla virală „Your Clip Was Featured!”:** Notificare automată și badge de *Official Contributor* când echipa de marketing include cadrul unui fan într-un clip oficial, stimulând distribuirea organică.
- **Formate native „Ugly UGC”:** Șabloane vizuale native suplimentare (versuri sincronizate la nivel de cuvânt, formate tip mesagerie/notițe) calibrate pe nișe muzicale (pop, trap, dance, indie).


---

## 6. Autenticitate, drepturi & responsabilitate

**100% footage real:** Nu generăm și nu clonăm voci, fețe sau imagini ale unor persoane reale. Localizarea se face exclusiv prin text pe ecran.

---

## 8. Arhitectură & rulare locală (MVP)

Proiectul este structurat ca monorepo **FastAPI (Python 3.12) + React / Vite (JavaScript)**, cu procesare media locală prin `ffmpeg` și analiză audio prin `librosa` + `faster-whisper`.

```text
backend/
  droploop/
    audio/      # beat tracking, detecție hook-uri, transcriere versuri, aliniere audio
    ingest/     # probe media, extragere audio, clasificare cadre, obstrucții, deduplicare
    edit/       # planificare shot-uri & Multi-Cam, variante, captions & referințe versuri
    render/     # randare 9:16 H.264/AAC, mix & automatizare crossfade Raw <-> Master
    insights/   # citire screenshot-uri analytics & diagnostic retenție
    llm/        # interfață multimodală (text, imagini, audio) cu cache pe disc & fallback offline
    api/        # endpoint-uri FastAPI + job-uri în fundal + cancel instant
frontend/
  src/          # interfață 3 pași (Analiză -> Studio de generare -> Insights), mod dark, 9:16
```

### Cerințe
- Python 3.12 (`uv` sau `venv`), Node.js 20+, `ffmpeg` & `ffprobe` în `PATH`
- Opțional: cheie API (`GEMINI_API_KEY` sau `ANTHROPIC_API_KEY`) în `backend/.env` — nucleul de analiză, sincronizare și randare funcționează și fără rețea (cu fallback local).

### Pornire rapidă (PowerShell / Windows)

```powershell

cd backend
python -m uvicorn droploop.api.main:app --reload --port 8000


cd frontend
npm install
npm run dev
```

### Verificare & teste

```powershell
backend\.venv\Scripts\ruff.exe check backend
backend\.venv\Scripts\pytest.exe backend -q
npm --prefix frontend run build
```
