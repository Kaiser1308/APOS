"""Authoring only: Python 3, Pillow 12.1.1, DejaVu fonts. No runtime changes.

Render faithful terminal excerpts from the exported capture, with editorial
captions outside the terminal. Line wrapping and time are edited for reading.
"""
import json
import textwrap
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "docs/assets"
PROOF = ASSETS / "proof"
FONT = Path("/usr/share/fonts/truetype/dejavu")
BG, INK, MUTED, GREEN, RED = "#202320", "#f2f0e7", "#c0c4b9", "#9cceaa", "#f3a69b"
transcript = json.loads((PROOF / "transcript.json").read_text())
red, green = [row for row in transcript if row["argv"][0] == "package"]
rh, gh = red["argv"][-1], green["argv"][-1]
assert rh in red["stdout"] and gh in green["stdout"]


def font(size, mono=False, bold=False):
    name = "DejaVuSansMono" if mono else "DejaVuSans"
    return ImageFont.truetype(str(FONT / (name + ("-Bold" if bold else "") + ".ttf")), size)


def frame(number, title, lines, footer, accent=INK):
    image = Image.new("RGB", (640, 560), BG)
    draw = ImageDraw.Draw(image)
    draw.text((28, 22), "APOS  /  PROOF IN MOTION", fill=MUTED, font=font(16, bold=True))
    draw.text((28, 60), title, fill=accent, font=font(30, bold=True))
    draw.text((28, 116), "ts-orders  /  GOAL-001  /  WP-MAIN", fill=MUTED, font=font(17, mono=True))
    draw.line((28, 150, 612, 150), fill="#565e53", width=1)
    y = 174
    for text, color in lines:
        for line in textwrap.wrap(text, 36, replace_whitespace=False, break_long_words=False) or [""]:
            size = min(26, int(584 / max(1, len(line)) / 0.603))
            draw.text((28, y), line, fill=color, font=font(size, mono=True))
            y += 35
        y += 5
    assert y <= 503, (title, y)
    draw.text((28, 520), footer, fill=MUTED, font=font(16))
    draw.text((580, 22), f"{number}/6", fill=MUTED, font=font(16))
    return image


frames = [
    frame(1, "An agent says: “Done.”", [
        ("Illustrative agent claim", MUTED),
        ("The actual gate will disagree.", INK),
        ("RED   " + rh[:10], RED),
        ("GREEN " + gh[:10], GREEN),
        ("Exact commits. Recorded checks.", INK),
    ], "Real CLI capture follows. Excerpts; timing edited."),
    frame(2, "Submit the exact commit.", [
        ("$ apos package submit", INK),
        ("  GOAL-001 WP-MAIN --commit", INK),
        (rh, INK),
        ("Configured: npx vitest run", MUTED),
    ], "Command from transcript; check command from the stored log."),
    frame(3, "RED. A boundary defect.", [
        (red["stdout"].splitlines()[0], RED),
        ("APOS-LOCKED fail:", RED),
        ("AC-2: an order placed exactly 30 days ago can still be cancelled", INK),
        ("Tests  1 failed | 7 passed (8)", MUTED),
    ], "Actual verdict and test-log excerpts. Exit 1.", RED),
    frame(4, "Fix the boundary. Commit again.", [
        ("src/cancel.ts", MUTED),
        ("- if (age >= MAX_AGE_MS)", RED),
        ("+ if (age > MAX_AGE_MS)", GREEN),
        ("Same locked tests. New commit.", INK),
    ], "Code excerpts from the real fixture diff; trailing throw omitted."),
    frame(5, "GREEN. Checks pass.", [
        (green["stdout"].splitlines()[0], GREEN),
        ("Tests  8 passed (8)", INK),
        ("Close-stage checks have not run.", MUTED),
    ], "Actual verdict and test-log excerpts. Exit 0.", GREEN),
    frame(6, "Evidence for the Human.", [
        ("RED   " + rh, RED),
        ("GREEN " + gh, GREEN),
        ("Goal verified. Not closed.", INK),
        ("Configured checks passed.", INK),
        ("Coverage is still a judgment.", MUTED),
    ], "Logs + exact commits retained. Human decides closure."),
]
frames[0].save(ASSETS / "proof.gif", save_all=True, append_images=frames[1:],
               duration=[2000, 2500, 4000, 2000, 3000, 3000], optimize=True, disposal=1)
frames[-1].save(ASSETS / "proof-static.png", optimize=True)

hero = f'''<svg xmlns="http://www.w3.org/2000/svg" width="960" height="440" viewBox="0 0 960 440" role="img" aria-labelledby="title desc">
<title id="title">APOS. Agents build. Evidence decides.</title>
<desc id="desc">An assurance layer for AI-built software. Real fixture commits {rh[:10]} and {gh[:10]} connect to their recorded red and green verdicts. Human decides closure.</desc>
<rect width="960" height="440" fill="{BG}"/>
<g font-family="Arial,Helvetica,sans-serif" fill="{INK}">
<text x="42" y="50" font-size="16" letter-spacing="3">ASSURANCE FOR AI-BUILT SOFTWARE</text>
<text x="35" y="222" font-size="178" font-weight="800" letter-spacing="-10">APOS</text>
<text x="44" y="286" font-size="38" font-weight="600">Agents build. Evidence decides.</text>
<text x="44" y="326" font-size="22" fill="{MUTED}">Your agents. Configured checks. The Human’s call.</text>
</g>
<g font-family="monospace" font-size="19">
<path d="M44 375 H916" stroke="#565e53"/>
<circle cx="53" cy="402" r="5" fill="{RED}"/>
<text x="70" y="409" fill="{RED}">{rh[:10]} / RED</text>
<path d="M300 402 H372 M366 396 L372 402 L366 408" fill="none" stroke="{MUTED}"/>
<text x="399" y="409" fill="{GREEN}">{gh[:10]} / GREEN</text>
<text x="720" y="409" fill="{MUTED}">LOGS RETAINED</text>
</g></svg>'''
(ASSETS / "hero.svg").write_text(hero)
print(f"proof.gif: 640x560, 6 frames, 16.5s, one play, {(ASSETS / 'proof.gif').stat().st_size} bytes")
