"""Authoring only: Python 3, CairoSVG 2.8.2, Pillow 12.1.1; no APOS runtime.

Export the owner-selected B artwork. Retain a complete first/final frame;
move the press gently, once, without hiding evidence or implying Human approval.
"""
from copy import deepcopy
from pathlib import Path
import xml.etree.ElementTree as ET

import cairosvg
from PIL import Image
from io import BytesIO
import json

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/assets/hero-b"
ET.register_namespace("", "http://www.w3.org/2000/svg")
S = "{http://www.w3.org/2000/svg}"
source = ET.parse(OUT / "source.svg").getroot()
transcript = json.loads((OUT.parent / "proof/transcript.json").read_text())
deliveries = [row for row in transcript if row["argv"][0] == "package"]
for row in deliveries:
    revision = row["argv"][-1]
    assert revision in row["stdout"]
    assert revision[:10] in ET.tostring(source).decode()


def export(mobile=False):
    root = deepcopy(source)
    if mobile:
        root.set("viewBox", "0 0 480 760")
        # Editorial title above the same press/dossier composition, never a crop.
        children = list(root)
        for child in children:
            root.remove(child)
        for child in children[:3]:
            root.append(child)
        ET.SubElement(root, S + "rect", width="480", height="760", fill="#f2f3ed")
        ET.SubElement(root, S + "rect", y="285", width="480", height="475", fill="#e5ed28")
        title = ET.SubElement(root, S + "g", transform="translate(0 -5)")
        for child in children[5:10]:
            title.append(child)
        art = ET.SubElement(root, S + "g", transform="translate(-302 287) scale(.83)")
        for child in children[10:-2]:
            if child.get("data-step") in ("0", "1"):
                child.set("transform", "translate(135 85) scale(.75)")
            art.append(child)
        for text in root.iter(S + "text"):
            if text.get("class") == "t":
                text.set("style", "font-size:22px")
            if text.text == "Recorded with this commit":
                text.text = "Bound to this revision"
            if text.text == "Human decision:":
                text.text = "Human:"
    root.set("width", "480" if mobile else "960")
    root.set("height", "760" if mobile else "480")
    name = "mobile" if mobile else "desktop"
    svg = ET.tostring(root)
    (OUT / f"{name}.svg").write_bytes(svg)

    def raster(tree):
        return Image.open(BytesIO(cairosvg.svg2png(bytestring=ET.tostring(tree)))).convert("RGB")

    still = raster(root)
    still.save(OUT / f"{name}.png")
    frames = [still]
    # Press head only: 8 px travel at source size. Paper, stamps and decision stay still.
    press = next(el for el in root.iter(S + "path") if el.get("d") == "M546 63h293l40 45H506Z")
    base = press.get("transform", "")
    offsets = [1, 2, 4, 6, 8, 8, 6, 4, 2, 1, 0]
    for offset in offsets:
        press.set("transform", f"{base} translate(0 {offset})")
        frames.append(raster(root))
    frames.append(still)
    # Omit loop extension: play once, then rest on the useful complete final frame.
    frames[0].save(OUT / f"{name}.gif", save_all=True, append_images=frames[1:],
                   duration=[1800] + [140] * len(offsets) + [4000], optimize=True,
                   disposal=1)
    print(name, still.size, (OUT / f"{name}.gif").stat().st_size, "bytes; 7340 ms; once")


export()
export(mobile=True)
