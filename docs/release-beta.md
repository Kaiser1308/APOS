# APOS beta release procedure

The latest published Linux prerelease is [0.1.0-beta.2](https://github.com/Kaiser1308/APOS/releases/tag/v0.1.0-beta.2) (source `fb2ba356a6fa8cfb74d886e99f174e88861bb5d9`). The next candidate is **0.1.0-beta.3**; its notes are prepared in [release-beta3-notes.md](release-beta3-notes.md). Distribute through GitHub Releases with a tarball and `SHA256SUMS`; the npm package remains private. Do not replace existing tags or assets, or publish to npm. Windows product support is deferred; retain the Ubuntu and Windows package CI checks and report their evidence separately from retained-artifact testing.

## Freeze and build

Wait for the Lead to supply an immutable main SHA with all required CI checks green. The final source must contain the reviewed version change, and the reviewed version PR merge must be an ancestor. Inspect the diff from the previous release's source (`release_previous_sha`) before freezing notes. A preparation build is not the final artifact.

Use Linux, Node.js 24+, npm and Git, with access to dependencies through registry or cache. Record the full SHA, OS, Node/npm/Git versions, lockfile digest, commands and logs. Build from a fresh clone checked out detached at the exact commit, inside a new directory, so the packed `dist/build-info.json` records that commit; confirm its files match `git archive` of the same commit. Never pack a dirty checkout or edit an unpacked artifact to change its version. In Bash, set `release_version` to the version being released (for example `0.1.0-beta.3`), `release_previous_sha` to the previous release's full source SHA, `release_sha` to the reviewed full immutable main SHA, `release_version_merge` to the reviewed version PR merge SHA, and `release_root` to a new nonexistent absolute directory. Required CI must be green at that exact source SHA before these commands:

```bash
set -euo pipefail
: "${release_version:?Set the version being released}"
: "${release_previous_sha:?Set the previous release source SHA}"
: "${release_sha:?Set the reviewed full immutable main SHA}"
: "${release_version_merge:?Set the reviewed version PR merge SHA}"
: "${release_root:?Set a new nonexistent absolute directory}"
[[ "$release_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]
for release_ref in "$release_sha" "$release_version_merge" "$release_previous_sha"; do
  [[ "$release_ref" =~ ^[0-9a-f]{40}$ ]]
  git cat-file -e "$release_ref^{commit}"
done
[[ "$release_root" = /* && "$release_root" != / ]]
test ! -e "$release_root"
test ! -L "$release_root"
git merge-base --is-ancestor "$release_sha" origin/main
git merge-base --is-ancestor "$release_version_merge" "$release_sha"
git merge-base --is-ancestor "$release_previous_sha" "$release_sha"
mkdir "$release_root"
mkdir "$release_root/source" "$release_root/artifacts"
git log --first-parent --oneline "$release_previous_sha..$release_sha" > "$release_root/first-parent-log.txt"
git clone --quiet --no-local --no-checkout "$(git rev-parse --show-toplevel)" "$release_root/source"
git -C "$release_root/source" checkout --quiet --detach "$release_sha"
test "$(git -C "$release_root/source" rev-parse HEAD)" = "$release_sha"
test -z "$(git -C "$release_root/source" status --porcelain --untracked-files=all)"
mkdir "$release_root/archive"
git archive "$release_sha" | tar -x -C "$release_root/archive"
diff -r --no-dereference --exclude=.git "$release_root/archive" "$release_root/source"
printf '%s\n' "$release_sha" > "$release_root/source-sha.txt"
cd "$release_root/source"
test "$(node -p 'require("./package.json").version')" = "$release_version"
test "$(node -p 'require("./package-lock.json").version')" = "$release_version"
node --version
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)'
npm --version
git --version
sha256sum package-lock.json
npm ci --no-audit --no-fund
export GIT_AUTHOR_NAME="Release fixture" GIT_AUTHOR_EMAIL="fixture@example.invalid"
export GIT_COMMITTER_NAME="Release fixture" GIT_COMMITTER_EMAIL="fixture@example.invalid"
npm run typecheck
npm run skills:check
npm exec vitest run src/cli/json-contract.test.ts src/app/package-revision.test.ts
npm run test:package
test "$(git rev-parse HEAD)" = "$release_sha"
test -z "$(git status --porcelain)"
npm pack --json --pack-destination "$release_root/artifacts" > "$release_root/pack.json"
cd "$release_root/artifacts"
release_tarball="apos-$release_version.tgz"
test -f "$release_tarball"
sha256sum "$release_tarball" > SHA256SUMS
sha256sum -c SHA256SUMS
tar -tzf "$release_tarball" > "$release_root/contents.txt"
tar -xzOf "$release_tarball" package/dist/build-info.json > "$release_root/build-info.json"
test "$(node -p 'require(process.argv[1]).commit' "$release_root/build-info.json")" = "$release_sha"
```

The clone is a real checkout of `release_sha`: `npm pack` records that commit in `dist/build-info.json` (an export plus `git init` records `null`, and `apos --version` then shows no commit), and `test:package` enumerates its tracked files. The archive comparison shows the clone holds exactly the committed tree; ignored build products (`node_modules/`, `dist/`) stay out of `git status`, which must remain clean through packing. Set fixture Git author/committer identity without changing global configuration. Go and gotestsum enable adapter/catalog checks; CI requires both. Preserve original installer assertions, including synthetic same-build replacement checks, which do not establish real cross-release compatibility.

Inspect the retained tarball: `dist/cli.js`, `dist/ui/` (inline page/style/script modules), bundled `skills/`, `catalog/`, `scripts/go-junit/main.go`, manifest and README (the repository currently has no LICENSE file). No controller state, local agent files, secrets or unrelated scripts may be packed. Check packaged README links are hosted and pinned guide/visual targets exist. CLI version must match manifest and lockfile. Keep build products outside tracked source.

## Verify the retained artifact

In the same shell (with `release_root`, `release_version` and `release_sha` still set), install the exact tarball into a fresh prefix and confirm the installed CLI reports the release version and commit:

```bash
set -euo pipefail
release_prefix="$release_root/verify-prefix"
test ! -e "$release_prefix"
npm install --prefix "$release_prefix" "$release_root/artifacts/apos-$release_version.tgz"
release_reported="$("$release_prefix/node_modules/.bin/apos" --version)"
printf '%s\n' "$release_reported" | tee "$release_root/installed-version.txt"
[[ "$release_reported" == "$release_version (commit ${release_sha:0:12}, built "* ]]
```

Use its npm shim, an independent disposable Git project and isolated `APOS_HOME`. Check version, help, init, skills-check, setup draft and draft Goal create/show only. Never invoke Human decisions or use a real controller. Start `apos ui --port 0`, record its assigned loopback port, and check root HTML, snapshot API, draft Goal detail/story/source, inline CSS/script resources and rejected write requests. Stop the server and compare controller bytes before/after these read-only requests. HTTP checks establish serving behavior, not visual acceptance.

Download and checksum the actual retained assets of the previous release (for beta.3, `v0.1.0-beta.2`). At one isolated prefix install the previous release, then the candidate, reinstall the previous release and uninstall. Snapshot project and populated controller home before each boundary, including managed instructions and customized agent skills; confirm byte-for-byte preservation. Reading a shared draft fixture is limited compatibility evidence, not proof for every newer event/schema case. Reinstalling binaries does not reverse migrations or journal events. Stop all APOS processes and back up project/controller state before real updates; restore a consistent backup when needed. See [mixed-version guidance](https://github.com/Kaiser1308/APOS/blob/main/docs/guide.md#mixed-apos-versions).

## Final notes and publication

Prepare notes from the candidate's notes file (for beta.3, [release-beta3-notes.md](release-beta3-notes.md)), replacing placeholders with frozen evidence and removing preparation instructions. Use a final title without “draft”. Report per-check results separately from Human acceptance; UI is read-only and README demonstrations use synthetic fixtures. State only changes present in the frozen source; do not repeat warnings for issues already solved, list closed issues as open, or carry stale vulnerability counts. Do not claim Windows support while it is deferred.

The owner authorized this release; the Lead coordinates final publication after review and the final green SHA. Preparation does not tag or upload anything. Publish only the retained, retested final tarball and checksum as a public prerelease at `v$release_version` targeting `release_sha` (`gh release create "v$release_version" --prerelease --target "$release_sha" ...`); verify tag target and downloaded hash afterward. Never silently replace mismatched assets, or touch earlier tags and releases. After publication, a README-only follow-up PR links the published tag and assets; the version PR must not describe the release as published. A clean export is not independent provenance or a reproducibility guarantee. Checksums detect corruption but do not authenticate publishers; no signature is promised. Documentation may follow main and require network; the package is not an offline bundle.
