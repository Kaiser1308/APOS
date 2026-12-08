# APOS Attention-first delivery evidence

Owner selected A (“theo đề xuất”). Production is based on `origin/main` `fa35f4c`, preserving prototype source on local branch `Kaiser1308/apos-uiux-redesign` at `676d8c8`. This branch contains no prototype B, comparison chrome, embedded sample data, README hero changes, new dependencies or backend/CLI changes.

## Delivered behavior

Needs you separates pending Human decisions from notices. Goals retains search, holder groups and Done/archive access. Kế hoạch keeps requirement dispositions, deferred/sketch notices and source metadata. Opening a Goal defaults to Overview with status, budget, declared risks, assurance limits/exceptions and all package dependencies. Story preserves Human/Lead/owner records. Gates distinguishes Goal/package/post-merge scopes with full commit IDs; check disclosures expose reasons, failures, base/delivery logs, exit codes and timeouts. Logs/source versions read only existing APIs inside the selected Goal. Timeline uses the server's real before cursor.

Load generations prevent late Goal/story/document/history reads from overwriting another selection. Snapshot failure retains last-good data with its read time; incomplete journals display a partial-inbox notice and suppress plan. Search, holder, list scroll, check expansion and log-return keyboard focus are retained. Skip-to-content preserves the Goal URL. All agent data uses DOM textContent, including hostile source/log content.

The visual system follows A's quiet frame, 24px heading, neutral lifecycle/holder labels, semantic gate colors and full-width detail. Existing system fonts preserve the server CSP and offline build; no font loading policy is weakened. Screenshot review moved assurance before the long dependency list in DOM/phone order, paired it beside packages on desktop, removed repeated budget copy and increased data sublines to 13px. No stronger guarantee is inferred from green or verified.

## Automated execution

```sh
APOS_UI_CHROME=/path/to/chromium npx vitest run src/ui/page-browser.test.ts src/ui/ui.test.ts src/ui/ui-home-migration.test.ts
npm run build
npm run lint
npm run deps:check
npm run typecheck
npm run format:check
```

Local result: **34 tests passed** (13 real Chromium user-flow regressions plus 21 existing UI/server/migration tests). A further focused gate-scope case passed after adding Goal/post-merge/unverifiable assertions. All listed build/static checks passed. The browser harness uses built-in Node HTTP/WebSocket and an existing Chromium executable; it adds no package. `APOS_UI_CHROME` / `CHROME_PATH`, standard Linux Chrome/Chromium and Windows Chrome/Edge locations are detected. Browser tests explicitly skip when no executable is available; this is not a claim of browser coverage on such a machine.

Red/green evidence: the initial three user flows failed against the old UI; separate regressions failed for malformed initial fragments, lost log-reader focus, hidden assurance exceptions and skip-link navigation before their fixes. Existing assertions were not removed or weakened. Gherkin in `apos-uiux-a.feature` records the approved acceptance flows; executable coverage is Vitest + Chromium CDP rather than adding Playwright/BDD dependencies.

Existing security tests still enforce loopback/foreign Host/method restrictions, same-byte log hashing, path confinement, moved/symlink log refusals, torn-line behavior and text-only rendering. No server/read-model behavior changed. Full unrelated suite, benchmark and package matrices are left to normal CI; there was no CI polling.

## Actual browser execution

Orca browser at 1280×900, 768×1024 and 390×844 inspected the actual production page, not the throwaway HTML. The disposable ts-orders journal at `/tmp/apos-demo-ts-orders-LVvA5a/home/projects/v3-repo-c2281f35e5e3` was served by unchanged `startUi`: triage, Goal, scopes/checks, source document and refusal of external demo logs were executed. The app never substitutes offline bytes for a failed API call.

Separate controlled HTTP fixtures rendered the same production PAGE for multi-Goal holder/archive navigation, 12-package dependency relationships, lifecycle labels, empty/loading/initial-error/stale/partial states. These are controlled field/response tests, not a claim that a real controller generated every combined sample. Automated race tests use delayed HTTP replies deliberately. Synthetic data never enters the production page bundle.

Keyboard: phone Menu opens with Enter, next Tab reaches Needs you with visible outline, Escape returns to Menu. Automated tests additionally verify reader focus survives async completion and returns to the exact log control. Reduced-motion media emulation reports true and zero animations. A 640-CSS-pixel viewport at 2× device scale checks the 1280px/200%-zoom equivalent without horizontal overflow. This is an emulated zoom equivalent, not an OS magnifier claim. Paired text/status contrasts in light and dark are at least **6.26:1**. Final app inspector at 1440/768/390: **0 FAIL, 0 WARN**. Actual screenshots were visually inspected after layout fixes.

Committed screenshots in `apos-uiux-a-evidence/`:

- `before-desktop.png`, `before-phone.png`: original UI, same disposable ts-orders Goal, system dark theme.
- `attention-desktop.png`, `detail-desktop.png`, `detail-phone.png`, `detail-dark-phone.png`: final A, actual read-only journal.
- `log-refusal-phone.png`: honest failure state from the actual log API; older capture before the final 13px subline adjustment.

Additional captures and contrast measurements are retained in `/tmp/apos-uiux-a-evidence/`, including tablet, zoom equivalent, controlled large dataset and failure states. Existing actual source document and rejected logs were exercised; post-merge/manual-pending/unverifiable grouping and older-page pagination have automated controlled-response coverage. No live owner/controller data or Human command was used.

## Review limits and rollback

No independent reviewer was spawned because this dispatch explicitly requires doing the work alone; Lead arranges review of the frozen PR SHA. The local self-review checked unchanged API/authority boundaries, safe text placement, async generations, key/commit binding, focus restoration, lifecycle labels, empty/partial states and the absence of prototype code/data. Cross-engine screen readers, OS-level 200% browser zoom and very large real controller journals still warrant review; no such validation is claimed here.

Rollback is a revert of this UI-only PR. There are no migrations, persisted browser settings, new services or dependency changes to undo. Do not merge until the normal PR checks and owner/Lead review are satisfied.

## Independent-review corrections

The frozen implementation `0c51d716cb13f84b0cb4001a6295d08815f6391a` received three P2 findings: refresh could join disjoint history windows while retaining an obsolete cursor; unreadable rows appeared under Human in All but vanished under the Human filter; source-version replacement overwrote the Goal return context. Each was verified against the real read-model shape and rendered Chromium controls before correction. Original assertions remain unchanged.

History now has one explicit contiguous-window policy. A successful off-Timeline refresh that changes the newest event replaces the displayed history and cursor together with the latest server page. Unchanged heads retain already-loaded older pages. A window being read in Timeline remains fixed until the user chooses **Latest events**, which starts a new latest-page window. Resetting a window invalidates older requests for its previous cursor. If an explicit latest request is overtaken by a newer automatic read, the latest intent persists until the current response applies; late responses cannot restore the old window. The UI describes this policy rather than silently presenting a union with gaps.

Unreadable rows use one Human-bucket fallback for both grouping and filtering; their visible “Unknown holder” and integrity-error notice remain honest. No controller holder or authority is synthesized. Source readers retain the original Goal scroll/trigger across replacements and retries, including late version responses; Story and toolbar source controls have distinct focus identities so Back returns to the actual initiating control.

Seven additional native Chromium regressions cover the exact missing-holder row, the 400→700 disjoint-page jump with every event reachable through cursors 501/301/101, a pending obsolete older page after rebase, fixed-window reading plus explicit latest, competing latest reads, source versions 1→2→3 with version 2 arriving late and return at 500px, and the duplicate-label Story source trigger. Review-fix validation and final frozen SHA are recorded in `/tmp/apos-uiux-a-review-fixes.md`; these are UI-only changes with the same rollback and server/privacy boundaries.
