# Xưởng in chứng cứ — selected README hero B

The owner selected B (“Ok mẫu B”). The comparison source remains on the
`Kaiser1308/apos-hero-concepts` branch at
`382e31849e944b7f9f3c8876f47aa092c5ad7a7d`, under
`prototypes/apos-hero-concepts/index.html`; A/C and prototype controls are deliberately
absent from production. `source.svg` retains only the selected original artwork.

The physical press is an illustration of binding recorded checks to an exact
revision, rather than an APOS screen or a claim that software prints documents.
The red and green short hashes come from the captured `ts-orders` fixture in
`../proof/transcript.json`: `60713440b8` and `e5bdbca45b`. Configured checks pass;
Human closure remains pending. The illustration's word “proof” means that recorded
evidence, not complete test coverage or proof of correctness.

## Export

Authoring tools only, outside the package/runtime dependency tree:

```bash
python3 -m venv --system-site-packages /tmp/apos-hero-export
/tmp/apos-hero-export/bin/pip install CairoSVG==2.8.2 Pillow==12.1.1
/tmp/apos-hero-export/bin/python scripts/render-readme-hero.py
```

Use Linux with Cairo and fontconfig (Liberation Serif/Sans resolving Georgia/Arial).
Fonts are local system fallbacks, never network requests. Raster appearance can
vary with the installed fonts/Cairo; use the committed PNG/GIF for exact pixels.
The SVG source is original code, with no stock or generated artwork.

Exports: desktop 960 × 480; mobile 480 × 760. Mobile stacks the editorial headline
above the same press and dossier and scales the rejected slip into the left gap.
SVG/PNG are fully static alternatives. GIF first and final frames show the complete
composition. One press cycle travels 8 source pixels over 1.54 seconds, after a
1.8-second hold, then rests for 4 seconds: 7.34 seconds total, no loop extension,
no flashing, no hidden evidence, no automatic Human decision. Some viewers may
choose their own GIF replay policy. README uses picture media sources for phones
and reduced motion; direct static links cover clients that ignore picture media.

No APOS command or owner state is needed to reproduce these assets. The terminal
capture and real UI below the hero remain the product evidence.
