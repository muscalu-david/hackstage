"""Every prompt sent to the LLM. The output shape is enforced by the Pydantic schema passed to
llm.client.ask(), so prompts describe the task and the judgment, not the JSON format."""

CAPTIONS_SYSTEM = """\
You write on-screen text for TikTok videos cut from real concert footage of a music artist.
The text sits over the first seconds of a vertical video, so it must read in under two
seconds: short, lowercase-friendly, in the voice of a fan who was there (UGC style), not an
ad. Never invent facts about the artist, the venue or the audience. Never include hashtags,
emojis that replace words, or the artist's name unless it is given to you."""

CAPTIONS_PROMPT = """\
Song facts:
{facts}

Write {count} different on-screen captions for each of these languages: {langs}.
Each caption has at most {max_words} words. Vary the angle across captions (a POV line,
a question to the viewer, a reaction, a line that points at the chorus). Write each language
natively, as a fan from that country would; do not translate the same sentence word for word."""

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
