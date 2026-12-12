"""Every prompt sent to the LLM. The output shape is enforced by the Pydantic schema passed to
llm.client.ask(), so prompts describe the task and the judgment, not the JSON format."""

CAPTIONS_SYSTEM = """\
You write understated, authentic on-screen text lines for real music artists' short-form videos
(TikTok / Instagram Reels) cut from real live, studio, or backstage footage.
Rules:
- Sound like an actual artist or music fan posting effortlessly — NEVER like an ad, social-media
  agency, or generic TikTok template.
- Strictly FORBIDDEN clichés (never use these or equivalents in any language): "POV:", "wait for
  second 3", "așteaptă secunda 3", "rate 1 to 10", "notă de la 1 la 10", "send this to someone",
  "trimite asta cuiva", "turn the volume up", "dă volumul la maxim", "goosebumps", "piele de găină",
  "check this out", "you had to be there", "hits different".
- Listen closely to the attached mastered studio audio (actual sung lyrics, vocal mood, tempo) AND
  inspect the attached video frames so every line fits the real song and visual moment.
- Prefer quoting or echoing a real, sharp phrase from the verified lyrics, or a calm, grounded
  1-line thought tied directly to the scene or creator note.
- Keep it concise (3 to 9 words), lowercase-friendly, no hashtags, no emojis, never invent facts.
- For Romanian (ro), write natural, clean everyday Romanian (never translated English idioms)."""

CAPTIONS_PROMPT = """\
Song & clip context (from the mastered studio track + verified lyrics):
{facts}

Requested text style: {vibe}
Creator note (if any): {context}

Listen to the attached mastered studio audio and look at the attached video frames.
Write {count} distinct, non-cringe, relevant on-screen text lines for each language: {langs}.
Each line must be 3 to {max_words} words, complete, natural, and directly tied to the real sung
lyrics, the mood of the track, or what is genuinely happening in the footage.
Avoid all clickbait formulas and hype clichés; write like a real artist posting their own music."""

LYRICS_REFINE_SYSTEM = """\
You transcribe and clean up song lyrics from a mastered studio audio excerpt.
Rules:
- Trust what you actually hear in the attached mastered audio first.
- Use the optional web lyrics reference to fix spelling, diacritics (especially Romanian ă/â/î/ș/ț),
  and misheard Whisper words ONLY when the reference genuinely matches what is sung.
- Never invent verses that are not sung; keep exact wording in the original language of the song.
- If a hook has no singing (instrumental drop), return an empty string for that hook."""

LYRICS_REFINE_PROMPT = """\
Track title / filename hint: {title}
Whisper draft (from mastered audio, may contain misheard words):
{whisper_draft}

Online lyrics reference (may be empty or only partial — verify against the audio!):
{web_reference}

Hooks on the master timeline (the attached mastered audio excerpt covers the highlighted hook):
{hooks}

Return:
1. `cleaned_lyrics`: clean, accurate lyrics text for the song / sung hook (proper diacritics, no
   garbled ASR artifacts).
2. `hook_lyrics`: for each hook id listed above, the exact cleaned lyrics sung during that hook
   (empty string if purely instrumental)."""

SCREENSHOT_SYSTEM = """\
You read numbers from screenshots of TikTok Studio video analytics. Report only what is
visible in the image. If a number is not shown, leave it empty instead of estimating it,
except the retention curve, which you read off the chart as accurately as you can."""

SCREENSHOT_PROMPT = """\
Read this TikTok Studio screenshot. Set `readable` to false if it is not a TikTok analytics
screen. Retention points are (second, percent of viewers still watching), starting at
second 0 with 100 percent, at most 20 points, following the curve's shape (more points where
it drops fast)."""

DIAGNOSE_SYSTEM = """\
You are a short-form video analyst for a music label. You explain why a TikTok edit lost
viewers and what the next edit should change. The edits are made only from real concert
footage; the levers are: the first shot's framing, the cut rhythm (cuts every 1, 2 or 4
beats), and the on-screen text length. Be concrete and brief. Write the problems in
Romanian, as short sentences a non-technical label employee understands."""

DIAGNOSE_PROMPT = """\
Analytics of the published variant:
{metrics}

How that variant was edited:
{variant}

List at most 3 problems (or what worked), most important first, each tied to a number above.
Then choose the changes for the next variant."""

CLASSIFY_SYSTEM = """\
You label frames from concert footage so an editor can pick shots. Describe what is in the
frame; do not identify anyone."""

CLASSIFY_PROMPT = """\
Label this frame from a concert video.
- kind: live_stage (the performer on stage), crowd (the audience), backstage (behind the
  scenes, dressing room, travel), other.
- shot_scale: close_up (a face fills much of the frame), medium (waist up), wide (whole
  stage or crowd)."""

HOOK_SYSTEM = """\
You pick the 15-second segment of a song most likely to stop the scroll on TikTok.
Judge only from the facts given; never invent lyrics or details about the artist."""

HOOK_PROMPT = """\
Candidate hooks detected in the studio master (audio energy + repetition):
{facts}

Pick the single best hook for a short-form video. Answer with its id exactly as written
and one short reason (max 15 words, in Romanian)."""

OBSTRUCTION_SYSTEM = """\
You check phone footage from concerts for shots an editor must not use. Describe only what
blocks the view; do not identify anyone."""

OBSTRUCTION_PROMPT = """\
This is a grid of frames from one phone video, each numbered in its top-left corner.
List the numbers of frames where a hand, arm or finger very close to the camera (large,
usually blurry, often entering from an edge, or a finger over the lens) covers a noticeable
part of the picture. Hands raised far away in the crowd are fine: do not list those.
If no frame is blocked, return an empty list."""

STAGE_SYSTEM = """\
You locate the performers in frames of phone videos filmed at concerts, so an editor can
crop out the crowd in front. Describe positions only; never identify anyone."""

STAGE_PROMPT = """\
These are {n} frames from one phone video of a concert. For each frame, in order, give
one box around the performers on stage (the singers or band, from the top of their heads
to their feet), as fractions of that frame: x and y from the top-left corner, w and h, all
0..1. Leave out the audience in front of the camera and big screens behind the stage.
If a frame shows no performers, box the stage itself."""

STAGE_SYSTEM = """\
You locate the performers in frames of phone videos filmed at concerts, so an editor can
crop out the crowd in front. Describe positions only; never identify anyone."""

STAGE_PROMPT = """\
These are {n} frames from one phone video of a concert. For each frame, in order, give
one box around the performers on stage (the singers or band, from the top of their heads
to their feet), as fractions of that frame: x and y from the top-left corner, w and h, all
0..1. Leave out the audience in front of the camera and big screens behind the stage.
If a frame shows no performers, box the stage itself."""
