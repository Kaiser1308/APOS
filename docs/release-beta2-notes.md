# APOS 0.1.0-beta.2 — Linux prerelease

Preparation template: UI #160 is included in this branch. Freeze changes against the final green main SHA, build and test a new final artifact, replace placeholders and remove this paragraph before publication; preparation archives must never be uploaded.

APOS checks agent-delivered changes against configured gates; it does not start or manage agents. This early beta is intended for Linux evaluation.

- Fix [#124](https://github.com/Kaiser1308/APOS/issues/124): successful unpinned Goal close with `--json` reports operation success rather than exiting 3 because setup-dependent evidence is off. Individual evidence still describes what ran and what remains unverified.
- Fix [#127](https://github.com/Kaiser1308/APOS/issues/127): active package revisions preserve acceptance-to-checkId coverage instead of silently dropping required mapped checks.
- Compact human-readable requirement/evidence views, focused Goal evidence and Human notices from [#160](https://github.com/Kaiser1308/APOS/pull/160), with 160ms motion that respects reduced-motion preferences. The local UI is read-only; per-check evidence and Human acceptance remain distinct.
- Clearer README onboarding and illustrated workflow/proof demonstrations. Demonstrations use synthetic fixtures and do not establish production outcomes.

Source commit: `<final full SHA>`  
Artifact: `apos-0.1.0-beta.2.tgz`  
SHA-256: `<final retained artifact digest>`  
Exact-source CI: `<final green run URL>`  
Retained artifact validation: `<Linux environment, commands/results, skips>`

Requires Linux, Node.js 24+, Git and npm, with runtime dependencies through cache or registry. Download the tarball and `SHA256SUMS` from this release, then:

```sh
sha256sum -c SHA256SUMS
npm install --prefix /path/to/apos-install ./apos-0.1.0-beta.2.tgz
/path/to/apos-install/node_modules/.bin/apos --version
/path/to/apos-install/node_modules/.bin/apos --help
```

Compare the digest through a separately trusted channel when authenticity matters. To update, stop APOS processes, back up project/controller state and install at the existing prefix. Remove with `npm uninstall --prefix /path/to/apos-install apos`. Installation/removal boundary results: `<actual beta.1 → beta.2 → beta.1 and uninstall results>`. Reinstalling older binaries does not reverse migrations or newer journal events; a consistent backup may be required. See [installation and state guidance](https://github.com/Kaiser1308/APOS/blob/main/docs/guide.md#install).

Windows product support is deferred. Required Windows CI remains, but does not establish Windows support or verification of this retained tarball. Setup-dependent guarantees remain off without an approved setup; layers with no tests are unverifiable, and coverage enforcement does not prove agreed tests or criteria adequate. Human confirmation is not a security authentication boundary. Consult [assurance and limits](https://github.com/Kaiser1308/APOS/blob/main/docs/guide.md#the-assurance-table) and current issues.

Documentation links may follow main and differ from this build. This is not an offline bundle; builds are not guaranteed byte-for-byte reproducible, and no signature, attestation or independent artifact provenance is provided.
