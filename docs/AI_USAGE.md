# AI și biblioteci folosite

Toate video-urile sunt făcute doar din footage real al artistului. Nu generăm și nu clonăm voci, fețe sau imagini ale unor persoane reale. Fiecare video exportat poartă eticheta „AI-assisted edit”, atât în metadate, cât și pe imagine.

## Modele AI

| Ce | Unde în cod | Pentru ce |
|---|---|---|
| Google Gemini (implicit `gemini-3.5-flash-lite`, se schimbă cu `GEMINI_MODEL`), prin `google-genai` | `backend/droploop/llm/client.py` | Modelul folosit când există `GEMINI_API_KEY`: ascultă direct audio-ul masteruit + vede cadrele clipurilor pentru rafinarea versurilor (`edit/captions.py:refine_lyrics`) și generarea textelor social media, plus aceleași sarcini ca în rândul de mai jos. |
| Claude Opus 5.5 (`claude-opus-5-5`), Anthropic API | `backend/droploop/llm/client.py` | Alternativa când nu există cheie Gemini. Texte pe ecran în RO/EN/ES (`edit/captions.py`); citirea cifrelor din screenshot-uri TikTok Studio (`insights/screenshot.py`); diagnosticul retenției și schimbările pentru varianta următoare (`insights/diagnose.py`); etichetarea clipurilor după un cadru: scenă, mulțime sau backstage, și încadrarea (`ingest/classify.py`); momentele în care o mână sau un deget din fața camerei acoperă imaginea, ca să nu fie folosite în montaj (`ingest/obstruction.py`). |
| Whisper prin faster-whisper (model `small`, local, pe CPU) | `backend/droploop/audio/lyrics.py` | Versurile piesei, cu timpi pe cuvânt, extrase din masterul de studio. |
| LRCLIB / lyrics.ovh (API public text-only, opțional, fără media) | `backend/droploop/edit/lyrics_ref.py` | Referințe opționale de versuri (doar text/LRC) pentru corectarea diacriticelor și a cuvintelor cântate; fallback complet offline. |
| Claude Code | tot repo-ul | Asistent de programare în timpul hackathonului. |

Fiecare parte care folosește un LLM are o variantă de rezervă fără AI: texte predefinite, diagnostic pe reguli, clipuri neetichetate. Așa, nucleul produsului merge și fără rețea.

## Biblioteci

| Bibliotecă | Pentru ce |
|---|---|
| librosa, numpy, scipy, soundfile | Beat-uri, refrene, alinierea clipurilor pe master (chroma CENS + DTW) |
| ffmpeg / ffprobe | Citirea fișierelor, extragerea audio, randarea video 9:16 |
| pydantic | Contractele de date dintre module și API |
| google-genai | SDK-ul oficial pentru Gemini |
| anthropic | SDK-ul oficial pentru Claude |
| faster-whisper | Transcrierea versurilor |
| fastapi, uvicorn, python-multipart | Serverul HTTP pentru interfață |
| typer | Comenzile din terminal |
| pytest, ruff | Teste și verificarea codului |
| React, Vite | Interfața |
