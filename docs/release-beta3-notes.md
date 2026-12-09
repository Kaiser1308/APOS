# APOS 0.1.0-beta.3 — Linux prerelease

Preparation template: freeze changes against the final green main SHA, build and test a new final artifact, replace placeholders and remove this paragraph before publication; preparation archives must never be uploaded.

APOS checks agent-delivered changes against configured gates; it does not start or manage agents. This early beta is intended for Linux evaluation. Changes since [0.1.0-beta.2](https://github.com/Kaiser1308/APOS/releases/tag/v0.1.0-beta.2) (source `fb2ba356a6fa8cfb74d886e99f174e88861bb5d9`):

**Behavior changes to check before updating**

- A Goal is no longer approved silently without a setup ([#176](https://github.com/Kaiser1308/APOS/pull/176), #170). When no setup can be pinned, `goal approve`, `bug approve` and `maintenance approve` refuse and say how to approve one; `--no-setup --reason "<why>"` approves anyway, records the reason and lists the guarantees that are off.
- Locked acceptance tests are enforced at `outcome close` ([#165](https://github.com/Kaiser1308/APOS/pull/165)): close runs the layers and tools that report the mapped lock and rejects failed, skipped, missing or unreadable evidence.
- Locks from earlier Goals protect their recorded test files and test infrastructure in later Goals whenever the lock commit is an ancestor of the candidate ([#182](https://github.com/Kaiser1308/APOS/pull/182)). Drift fails closed; `apos tests audit-history` reports it read-only, and the Human authorizes an exact replacement or deletion with `apos tests authorize-history`. This is byte integrity, not proof that inherited tests still run; squash or rebase merges drop the ancestry it relies on.
- A hand-written executor that only declares an execution context no longer shares gate samples ([#174](https://github.com/Kaiser1308/APOS/pull/174)); it runs independently instead.

**New**

- Risk policy for setup v3 ([#167](https://github.com/Kaiser1308/APOS/pull/167)), opt-in through a Goal approved with `--setup-version` pointing to a v3 setup: the diff is evaluated against risk tags at submit, integrate, close and post-merge, and only the scanners the touched risk areas need are run. A narrower retry still runs tools an earlier attempt required. Risk Goals that need tests must pass testing and a test lock. Legacy setups and Goals keep their earlier contract.
- Shared tool runs within one gate ([#173](https://github.com/Kaiser1308/APOS/pull/173), [#174](https://github.com/Kaiser1308/APOS/pull/174), [#180](https://github.com/Kaiser1308/APOS/pull/180)): in one package submit or integration gate, a tool marked `shareInGate: true` runs once for inventory/locked-test checks and the layer gate when APOS can attest the same execution context at the spawn point. Retained samples are frozen. `node_modules` copied from the main checkout can be shared when its content fingerprint matches; `npm ci` and unattested trees still run independently. Close and post-merge never share.
- `apos setup draft` and `apos setup probe` suggest `shareInGate` per tool with a reason, and a bundled `apos-config` skill covers the setup flow ([#181](https://github.com/Kaiser1308/APOS/pull/181)). The Human still approves the setup.
- QA ([#175](https://github.com/Kaiser1308/APOS/pull/175), [#184](https://github.com/Kaiser1308/APOS/pull/184), [#185](https://github.com/Kaiser1308/APOS/pull/185)): a bundled `apos-qa` skill for a pre-approval review of a Goal against its source and a post-build run of an exact commit. `goal show` (text and `--json` `qa` object) reports QA status, digests and report path; `goal approve` prints the same advice to stderr before the Human confirmation when nothing else blocks. QA is self-reported advice: it gates nothing and adds no journal event.
- `apos --version` prints the built commit and time, the bin stays executable after a rebuild, and a source checkout whose HEAD moved past the build warns and refuses event writes with `Rebuild first` ([#176](https://github.com/Kaiser1308/APOS/pull/176)). An installed package is never flagged.

**Internal**

- State-machine and gate hotspots were split into smaller modules behind unchanged commands, events and JSON ([#164](https://github.com/Kaiser1308/APOS/pull/164)); the APOS repository now carries its own v3 setup ([#171](https://github.com/Kaiser1308/APOS/pull/171)), which is not part of the package.

Source commit: `<final full SHA>`  
Artifact: `apos-0.1.0-beta.3.tgz`  
SHA-256: `<final retained artifact digest>`  
Exact-source CI: `<final green run URL>`  
Retained artifact validation: `<Linux environment, commands/results, skips>`

Requires Linux, Node.js 24+, Git and npm, with runtime dependencies through cache or registry. Download the tarball and `SHA256SUMS` from this release, then:

```sh
sha256sum -c SHA256SUMS
npm install --prefix /path/to/apos-install ./apos-0.1.0-beta.3.tgz
/path/to/apos-install/node_modules/.bin/apos --version
/path/to/apos-install/node_modules/.bin/apos --help
```

Compare the digest through a separately trusted channel when authenticity matters. To update, stop APOS processes, back up project/controller state and install at the existing prefix. Remove with `npm uninstall --prefix /path/to/apos-install apos`. Installation/removal boundary results: `<actual beta.2 → beta.3 → beta.2 and uninstall results>`. Beta.3 can record events that beta.2 does not know (for example historical-lock authorizations); older builds cannot safely write Goals containing them. Reinstalling older binaries does not reverse migrations or newer journal events; a consistent backup may be required. See [installation and state guidance](https://github.com/Kaiser1308/APOS/blob/main/docs/guide.md#install).

Windows product support is deferred, and Windows package-gate time ([#183](https://github.com/Kaiser1308/APOS/issues/183)) remains open. Required Windows CI remains, but does not establish Windows support or verification of this retained tarball. Setup-dependent guarantees remain off without an approved setup; layers with no tests are unverifiable, and coverage enforcement does not prove agreed tests or criteria adequate. Human confirmation is not a security authentication boundary. Consult [assurance and limits](https://github.com/Kaiser1308/APOS/blob/main/docs/guide.md#the-assurance-table) and current issues.

Documentation links may follow main and differ from this build. This is not an offline bundle; builds are not guaranteed byte-for-byte reproducible, and no signature, attestation or independent artifact provenance is provided.
