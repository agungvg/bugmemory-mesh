#!/usr/bin/env python3
"""Build docs/demo.mp4 from real screenshots + real command output + TTS.
Requires: gTTS (pip), ffmpeg, Pillow. Frames are 1280x720 with a
burned-in caption bar carrying the narration text."""
import asyncio, os, subprocess, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = "/tmp/bugmemory-video"
os.makedirs(WORK, exist_ok=True)
W, H = 1280, 720
PAPER, INK, ACCENT, MUTED = (250, 247, 240), (26, 23, 18), (194, 65, 12), (107, 98, 87)
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SANS_R = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

SCENES = [
    ("title", "BugMemory Mesh. No agent solves the same bug twice."),
    ("hero", "Coding agents forget everything between sessions, so they re-explore the same dead-ends at full price. BugMemory Mesh gives triage, fixer and reviewer agents one shared incident memory, powered by Meko."),
    ("search", "Before fixing, an agent searches shared memory. Watch what surfaces first: not just the incident, but the dead-ends. Retrying 401s made logouts worse. Extending token lifetime only hid the race. The agent learns both failures before writing a line of code."),
    ("bench", "And it is measured, not asserted. The whole incident history is five thousand eight hundred forty-eight tokens. The retrieved slice is about four hundred sixty. That is ninety-two point one percent average token savings, with the relevant dead-end recalled in the top three, eight times out of eight."),
    ("gate", "Memory becomes knowledge through a gate. Agents record privately, request promotion, and a reviewer agent approves. The author cannot approve their own memory. That is enforced in code, and covered by tests."),
    ("audit", "Every step lands in an audit trail, so why did the agent do that is a two-minute lookup, not archaeology. Secrets and personal data are redacted before anything is written."),
    ("surfaces", "One memory, every interface: a CLI, an MCP server with eight tools for coding agents, a REST API, and this web demo. Without a Meko key it runs locally and says so. Set the key, and writes mirror to your Meko datapack in the cloud."),
    ("closing", "Postmortems humans forget, agents re-live. BugMemory Mesh makes the mesh remember. Dead-ends first."),
]

def font(path, size): return ImageFont.truetype(path, size)

def caption(img, text):
    d = ImageDraw.Draw(img, "RGBA")
    lines = textwrap.wrap(text, 72)
    bar_h = 34 + len(lines) * 30
    d.rectangle([0, H - bar_h, W, H], fill=(26, 23, 18, 235))
    y = H - bar_h + 16
    for line in lines:
        d.text((48, y), line, font=font(SANS_R, 23), fill=(250, 247, 240))
        y += 30
    return img

def fit_cover(img, w, h, top=0):
    scale = max(w / img.width, h / img.height)
    img = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
    x = (img.width - w) // 2
    return img.crop((x, top, x + w, top + h))

def terminal_frame(title, lines):
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    d.text((56, 40), title, font=font(MONO, 24), fill=(245, 158, 11))
    y = 96
    for line in lines:
        color = (220, 252, 231) if "YES" in line or "approved" in line else (245, 239, 227)
        if "DEAD END" in line or "rejected" in line: color = (254, 202, 202)
        d.text((56, y), line[:104], font=font(MONO, 20), fill=color)
        y += 30
        if y > H - 190: break
    return img

def build_frames():
    frames = {}
    logo = Image.open(f"{ROOT}/assets/logo-512.png").convert("RGBA")
    desktop = Image.open(f"{ROOT}/docs/screenshots/desktop.png").convert("RGB")
    mobile = Image.open(f"{ROOT}/docs/screenshots/mobile.png").convert("RGB")
    demo = open(f"{ROOT}/docs/demo-output.txt").read().splitlines()

    img = Image.new("RGB", (W, H), PAPER); d = ImageDraw.Draw(img)
    img.paste(logo.resize((220, 220)), (W // 2 - 110, 90), logo.resize((220, 220)))
    d.text((W // 2, 350), "BugMemory Mesh", font=font(SANS, 64), fill=INK, anchor="ma")
    d.text((W // 2, 435), "No agent solves the same bug twice.", font=font(SANS_R, 32), fill=ACCENT, anchor="ma")
    d.text((W // 2, 495), "Multi-agent incident memory on Meko · ContextCon", font=font(MONO, 22), fill=MUTED, anchor="ma")
    frames["title"] = img

    frames["hero"] = fit_cover(desktop, W, H, top=0)
    frames["search"] = fit_cover(desktop.crop((0, 620, desktop.width, 1420)), W, H, top=0)

    bench = [l for l in demo if l.startswith(("Corpus", "Retrieved", "Q:", "   baseline", "Average"))][:15]
    frames["bench"] = terminal_frame("$ npm run demo   # token efficiency, measured", bench)
    gate = [l for l in demo if "pending:" in l or "self-approval" in l or "approved by" in l]
    frames["gate"] = terminal_frame("$ npm run demo   # promotion gate", [
        "== 3. Promotion gate: private -> reviewer approval -> shared ==", ""] + gate + [
        "", "Author cannot self-approve. Reviewer approval stamps provenance."])
    audit = [l.strip()[:100] for l in demo if "memory_" in l][:6]
    frames["audit"] = terminal_frame("$ bugmemory audit   # why did the agent do that?", audit)

    img = Image.new("RGB", (W, H), PAPER); d = ImageDraw.Draw(img)
    d.text((64, 64), "One memory, every interface", font=font(SANS, 44), fill=INK)
    rows = [("CLI", "bugmemory search / add / promote / approve / audit / bench"),
            ("MCP server", "8 tools any coding agent can mount — search first, always"),
            ("REST API", "/api/search · /api/context · /api/audit · /api/bench"),
            ("Web demo", "mobile-first, live search over the real corpus"),
            ("Meko cloud", "MEKO_API_KEY set → writes mirror to your datapack"),
            ("Honest mode", "no key → LOCAL everywhere, no cloud claims")]
    y = 150
    for k, v in rows:
        d.text((64, y), k, font=font(SANS, 26), fill=ACCENT)
        d.text((300, y + 2), v, font=font(SANS_R, 24), fill=INK)
        y += 62
    frames["surfaces"] = img

    img = Image.new("RGB", (W, H), INK); d = ImageDraw.Draw(img)
    img.paste(logo.resize((180, 180)), (W // 2 - 90, 80), logo.resize((180, 180)))
    d.text((W // 2, 300), "Dead-ends first.", font=font(SANS, 58), fill=PAPER, anchor="ma")
    d.text((W // 2, 390), "github.com/agungvg/bugmemory-mesh", font=font(MONO, 28), fill=(245, 158, 11), anchor="ma")
    d.text((W // 2, 445), "npm run demo  ·  92.1% token savings  ·  8/8 dead-end recall", font=font(MONO, 22), fill=(200, 192, 175), anchor="ma")
    frames["closing"] = img
    return frames

async def tts(text, out):
    # gTTS (free) — edge-tts' websocket is blocked by some proxy setups.
    from gtts import gTTS
    gTTS(text, lang="en", tld="com").save(out)

def duration(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
        "format=duration", "-of", "csv=p=0", path]).decode().strip()
    return float(out)

def main():
    frames = build_frames()
    segments = []
    for i, (name, narration) in enumerate(SCENES):
        frame_path = f"{WORK}/frame-{i}.png"
        caption(frames[name].copy(), narration).save(frame_path)
        audio_path = f"{WORK}/audio-{i}.mp3"
        asyncio.run(tts(narration, audio_path))
        dur = duration(audio_path) + 0.45
        seg = f"{WORK}/seg-{i}.mp4"
        subprocess.run(["ffmpeg", "-y", "-loop", "1", "-i", frame_path, "-i", audio_path,
            "-t", f"{dur:.2f}", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
            "-c:a", "aac", "-b:a", "128k", "-shortest", seg],
            check=True, capture_output=True)
        segments.append(seg)
        print(f"scene {i} {name}: {dur:.1f}s")
    listing = f"{WORK}/list.txt"
    open(listing, "w").write("\n".join(f"file '{s}'" for s in segments))
    out = f"{ROOT}/docs/demo.mp4"
    subprocess.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", listing,
        "-c", "copy", out], check=True, capture_output=True)
    print(f"wrote {out}: {duration(out):.1f}s")

if __name__ == "__main__":
    main()
