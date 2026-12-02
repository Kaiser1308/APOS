# APOS 0.1.0-beta.1: proposed public prerelease

This is a release candidate procedure and draft, not a published release. The package is private to npm; the chosen distribution is a public GitHub Release in `Kaiser1308/APOS`, containing the tarball and its SHA-256 checksum. A public GitHub Release and its assets are publicly readable.

## Freeze and build

After the version PR is reviewed and merged, select the exact merged main commit and verify the required CI checks succeeded for that commit. Record its full SHA, the lockfile, OS, Node, npm, Git, commands and logs. Use Node 24 or newer and Git; build dependencies and npm registry or cache access are required.

Export the selected commit to an empty directory (for example, `git archive <full-sha>` into an empty source folder); do not pack from a working tree with changes. In that export run `npm ci` and then `npm pack --json --pack-destination <artifact-dir>`; retain `apos-0.1.0-beta.1.tgz`, the pack output and build logs. Do not modify the artifact after hashing it. A clean export and recorded SHA are useful evidence, but do not prove provenance or byte-for-byte reproducibility.

Calculate SHA-256 with `sha256sum apos-0.1.0-beta.1.tgz` on Linux or `Get-FileHash apos-0.1.0-beta.1.tgz -Algorithm SHA256` in PowerShell. Put the digest and filename in `SHA256SUMS`, retain the exact tarball, and check the digest again after every transfer. A checksum alongside the tarball detects corruption but does not authenticate its publisher: compare a digest obtained through a separately trusted channel when authenticity matters. No signature or attestation is promised.

## Verify the exact candidate

On Linux and Windows, install the candidate tarball into a fresh prefix and use its npm shim (`apos` on Linux, `apos.cmd` on Windows). Record OS and tool versions, commands, outputs and exit codes; verify `--version` reports `0.1.0-beta.1`, `--help`, `init`, `skills-check`, and `setup draft` in a disposable Git repository with an isolated `APOS_HOME`. Test uninstall and confirm the fixture's project files, agent instructions and controller state remain. Use a disposable Goal/event fixture when checking state; never run a real Human APOS decision as a test.

The existing package CI matrix runs on Ubuntu and Windows and requires Go and gotestsum. It tests installation and replacement of two synthetic version numbers of the same build; it does not establish compatibility between distinct releases. One prompted agent session on Linux has been observed reading installed instructions and running setup commands; this does not prove general agent behavior or Windows agent onboarding. Record exact candidate results rather than treating previous runs as proof.

When an earlier real release exists, verify upgrade and any rollback using the two exact release artifacts and backed-up fixture state, including newer event/schema cases and the documented mixed-version precautions. Reinstalling an older package does not reverse data migrations or events; compatibility has not been established.

## Publication: only after authorization

Present the frozen commit, CI results, exact artifact and checksum, verification logs, limitations, and the draft below to the Human. Only after explicit authorization may the designated maintainer create tag `v0.1.0-beta.1` at that commit, create a **public prerelease**, and upload the retained tarball and `SHA256SUMS`. Verify the tag points to the reviewed commit and the downloaded asset hash equals the retained hash; report any mismatch rather than silently replacing an asset. Publishing to npm is not part of this procedure.

## Draft prerelease notes

> **APOS 0.1.0-beta.1 — prerelease**
>
> APOS checks agent-delivered changes against configured gates; it does not start or manage agents. This is an early beta intended for evaluation.
>
> **Source commit:** `<full reviewed commit SHA>`  
> **Artifact:** `apos-0.1.0-beta.1.tgz`  
> **SHA-256:** `<verified artifact digest>`
>
> Requires Node.js 24+ and Git. Install the tarball with `npm install --prefix <install-dir> <path-to-tarball>` and invoke `<install-dir>/node_modules/.bin/apos` (Windows: `apos.cmd`). npm must be able to obtain runtime dependencies from a cache or registry. Compare the artifact digest with a separately trusted value before installation when authenticity matters.
>
> The install and removal checks use isolated fixture projects. Linux and Windows candidate verification: `<insert exact results and environment; do not claim success until run>`. Agent observation: one prompted Linux session; other agent and platform behavior is not established.
>
> There is no earlier APOS release with which to establish upgrade or rollback compatibility. Stop APOS processes and back up project and controller state before changing versions; restoring an older package does not undo migrations or new events. Consult the mixed-version guidance in the README.
>
> Setup and catalog documentation linked from the package follows GitHub `main`, may differ from this build and requires network access. The package is not an offline bundle. Builds are not guaranteed reproducible and checksums are not signatures.
