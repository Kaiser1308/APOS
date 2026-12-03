# README workflow asset

`workflow.gif` is an original code-rendered diagram, hosted in this repository. Its seven frames keep all text visible and highlight the five stages in order. It plays once over 5.2 seconds, then rests on the complete diagram. There is no loop extension, flashing, external service or runtime dependency.

Reproduce from the repository root with Python 3, Pillow 12.1.1 and DejaVu Sans:

```bash
python3 scripts/render-readme-workflow.py
```

Install Pillow in a separate authoring environment if needed (`python3 -m pip install Pillow==12.1.1`). On systems with fonts elsewhere, pass the directory containing `DejaVuSans.ttf` and `DejaVuSans-Bold.ttf` as the script's first argument. Exact bytes can vary with Pillow and font versions; these are authoring tools, not APOS dependencies.

The sequence summarizes the green path in [`docs/guide.md`](../guide.md#how-it-works): Human approval and selection, Lead planning, tests and implementation, the APOS commit gate, and Human closure. Red verdicts return work for revision. Test locking is conditional on the pinned setup; the diagram does not claim every Goal has locked tests.

The first and last frames contain the entire explanation. The README also supplies descriptive alt text and the same sequence in prose. GitHub supports animated GIFs and lets viewers control autoplay through its [accessibility settings](https://docs.github.com/en/account-and-profile/how-tos/account-settings/managing-accessibility-settings); motion is never needed to understand this figure.

## Proof in Motion

The current README uses a real red/green fixture capture and an unaltered read-only UI screenshot. See [the complete evidence and reproduction instructions](proof/README.md) for the capture transcript, Git bundle, log digests, authoring tools and timing disclosure. The older workflow asset above remains hosted for pinned README versions and the green-path reference.
