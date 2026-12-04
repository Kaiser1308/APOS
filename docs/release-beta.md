# APOS beta release procedure

The published Linux prerelease is [0.1.0-beta.1](https://github.com/Kaiser1308/APOS/releases/tag/v0.1.0-beta.1). The next candidate is **0.1.0-beta.2**. Distribute through GitHub Releases with a tarball and `SHA256SUMS`; the npm package remains private. Do not replace existing tags or assets, or publish to npm. Windows product support is deferred; retain the Ubuntu and Windows package CI checks and report their evidence separately from retained-artifact testing.

## Freeze and build

Compact requirement/evidence reading and motion from PR #160 are included through merge commit `132c08a0c1d89d11dff923b44583e9c4bf002af5`. The final source must also contain reviewed version changes. Wait for the Lead to supply an immutable main SHA with all required CI checks green. Verify fix commits `dc3665842869e14ffe0f6bbf2d5469b82f8fdbcd` (#124) and `e81c68be5137b27e52a78a666312e5747c38f09c` (#127), the UI merge, and version merge are ancestors. Inspect the diff from beta.1 source `62e58a99ae7dc4eced1cfd32b1cb7cc2da6cd42e` before freezing notes. A preparation build is not the final artifact.

Use Linux, Node.js 24+, npm and Git, with access to dependencies through registry or cache. Record the full SHA, OS, Node/npm/Git versions, lockfile digest, commands and logs. Export the exact commit to an empty directory; never pack a dirty checkout or edit an unpacked artifact to change its version. In Bash, set `release_sha` to the reviewed full immutable main SHA, `release_version_merge` to the reviewed version PR merge SHA, and `release_root` to a new nonexistent absolute directory. Required CI must be green at that exact source SHA before these commands:

```bash
set -euo pipefail
: "${release_sha:?Set the reviewed full immutable main SHA}"
: "${release_version_merge:?Set the reviewed version PR merge SHA}"
: "${release_root:?Set a new nonexistent absolute directory}"
release_ui_merge=132c08a0c1d89d11dff923b44583e9c4bf002af5
for release_ref in "$release_sha" "$release_version_merge" "$release_ui_merge"; do
  [[ "$release_ref" =~ ^[0-9a-f]{40}$ ]]
  git cat-file -e "$release_ref^{commit}"
done
[[ "$release_root" = /* && "$release_root" != / ]]
test ! -e "$release_root"
test ! -L "$release_root"
git merge-base --is-ancestor "$release_sha" origin/main
git merge-base --is-ancestor "$release_ui_merge" "$release_sha"
git merge-base --is-ancestor "$release_version_merge" "$release_sha"
git merge-base --is-ancestor dc3665842869e14ffe0f6bbf2d5469b82f8fdbcd "$release_sha"
git merge-base --is-ancestor e81c68be5137b27e52a78a666312e5747c38f09c "$release_sha"
mkdir "$release_root"
mkdir "$release_root/source" "$release_root/artifacts"
git archive "$release_sha" | tar -x -C "$release_root/source"
printf '%s\n' "$release_sha" > "$release_root/source-sha.txt"
cd "$release_root/source"
node --version
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)'
npm --version
git --version
sha256sum package-lock.json
npm ci --no-audit --no-fund
export GIT_AUTHOR_NAME="Release fixture" GIT_AUTHOR_EMAIL="fixture@example.invalid"
export GIT_COMMITTER_NAME="Release fixture" GIT_COMMITTER_EMAIL="fixture@example.invalid"
git init -q
git add .
npm run typecheck
npm run skills:check
npm exec vitest run src/cli/json-contract.test.ts src/app/package-revision.test.ts
npm run test:package
npm pack --json --pack-destination "$release_root/artifacts" > "$release_root/pack.json"
cd "$release_root/artifacts"
sha256sum apos-0.1.0-beta.2.tgz > SHA256SUMS
sha256sum -c SHA256SUMS
tar -tzf apos-0.1.0-beta.2.tgz > "$release_root/contents.txt"
```

The disposable Git repository lets `test:package` enumerate exported source files. Set fixture Git author/committer identity without changing global configuration. Go and gotestsum enable adapter/catalog checks; CI requires both. Preserve original installer assertions, including synthetic same-build replacement checks, which do not establish real cross-release compatibility.

Inspect the retained tarball: `dist/cli.js`, `dist/ui/` (inline page/style/script modules), bundled `skills/`, `catalog/`, `scripts/go-junit/main.go`, manifest and README (the repository currently has no LICENSE file). No controller state, local agent files, secrets or unrelated scripts may be packed. Check packaged README links are hosted and pinned guide/visual targets exist. CLI version must match manifest and lockfile. Keep build products outside tracked source.

## Verify the retained artifact

Install the exact tarball with `npm install --prefix <fresh-prefix> <absolute-tarball-path>`. Use its npm shim, an independent disposable Git project and isolated `APOS_HOME`. Check version, help, init, skills-check, setup draft and draft Goal create/show only. Never invoke Human decisions or use a real controller. Start `apos ui --port 0`, record its assigned loopback port, and check root HTML, snapshot API, draft Goal detail/story/source, inline CSS/script resources and rejected write requests. Stop the server and compare controller bytes before/after these read-only requests. HTTP checks establish serving behavior, not visual acceptance.

Download and checksum actual retained beta.1 assets. At one isolated prefix install beta.1, then beta.2, reinstall beta.1 and uninstall. Snapshot project and populated controller home before each boundary, including managed instructions and customized agent skills; confirm byte-for-byte preservation. Reading a shared draft fixture is limited compatibility evidence, not proof for every newer event/schema case. Reinstalling binaries does not reverse migrations or journal events. Stop all APOS processes and back up project/controller state before real updates; restore a consistent backup when needed. See [mixed-version guidance](https://github.com/Kaiser1308/APOS/blob/main/docs/guide.md#mixed-apos-versions).

## Final notes and publication

Prepare notes from [release-beta2-notes.md](release-beta2-notes.md), replacing placeholders with frozen evidence and removing preparation instructions. Use a final title without “draft”. Report per-check results separately from Human acceptance; UI is read-only and README demonstrations use synthetic fixtures. Do not repeat solved #124/#127 warnings, closed #98 as open, or stale vulnerability counts. #89 processing predates beta.1; do not claim its original field-log cause was resolved or automatic timeout scaling added.

The owner authorized this release; the Lead coordinates final publication after review and the final green SHA. Preparation does not tag or upload anything. Publish only the retained, retested final tarball and checksum as a public prerelease at `v0.1.0-beta.2`; verify tag target and downloaded hash afterward. Never silently replace mismatched assets. A clean export is not independent provenance or a reproducibility guarantee. Checksums detect corruption but do not authenticate publishers; no signature is promised. Documentation may follow main and require network; the package is not an offline bundle.
