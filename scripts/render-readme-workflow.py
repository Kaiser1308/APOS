"""Render the README diagram. Authoring only: Python 3, Pillow 12.1.1, DejaVu Sans.

Run from any directory: python3 scripts/render-readme-workflow.py
Optionally pass the directory containing DejaVuSans.ttf and DejaVuSans-Bold.ttf.
No APOS runtime dependencies. All frames contain the complete explanation.
"""

from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FONT_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(
    "/usr/share/fonts/truetype/dejavu"
)
OUT = ROOT / "docs/assets/workflow.gif"
BG, INK, MUTED, LINE, ACCENT = (
    "#f6f8fa", "#1f2328", "#59636e", "#d1d9e0", "#0969da"
)
STEPS = [
    ("Goal", "Human", "Approve + select"),
    ("Plan", "Lead", "Choose the HOW"),
    ("Commit", "Tester + Worker", "Tests* + code"),
    ("Gate", "APOS", "Check exact commit"),
    ("Close", "Human", "Decide on green"),
]


def font(size, bold=False):
    return ImageFont.truetype(
        str(FONT_DIR / ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")), size
    )


def frame(active):
    image = Image.new("RGB", (960, 280), BG)
    draw = ImageDraw.Draw(image)
    draw.text((28, 22), "FROM INTENT TO EVIDENCE", font=font(15, True), fill=MUTED)
    draw.text((28, 50), "One Goal. An exact commit. A recorded verdict.",
              font=font(24, True), fill=INK)
    for i, (title, owner, detail) in enumerate(STEPS):
        x = 28 + i * 184
        selected = active == i
        draw.rounded_rectangle((x, 108, x + 168, 220), radius=10,
                               fill="#ffffff", outline=ACCENT if selected else LINE,
                               width=3 if selected else 1)
        draw.text((x + 12, 119), f"0{i + 1}  {title}", font=font(19, True), fill=INK)
        draw.text((x + 12, 153), owner, font=font(16, True), fill=ACCENT)
        draw.text((x + 12, 184), detail, font=font(14), fill=MUTED)
        if i < 4:
            draw.line((x + 172, 164, x + 180, 164), fill=MUTED, width=2)
            draw.line((x + 177, 161, x + 180, 164, x + 177, 167), fill=MUTED, width=2)
    draw.text((28, 242), "Green path shown. Red returns to work.  *Test locking requires a configured setup.",
              font=font(16), fill=MUTED)
    return image


# No GIF loop extension: play once, then rest on the complete unhighlighted frame.
# Only a small outline changes; text and layout never move or disappear.
frames = [frame(None)] + [frame(i) for i in range(5)] + [frame(None)]
frames[0].save(OUT, save_all=True, append_images=frames[1:],
               duration=[700] + [700] * 5 + [1000], optimize=True, disposal=1)
print(f"{OUT.relative_to(ROOT)}: 960x280, 7 frames, 5.2s, one play, {OUT.stat().st_size} bytes")
