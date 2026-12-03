# APOS application UI/UX prototype v1

Design review only. Base: `origin/main` / `78c17a1`, isolated branch `Kaiser1308/apos-uiux-redesign`. No production UI, CLI, dependency, backend, or authority changes.

Open `prototypes/apos-uiux/apos-uiux-concepts-v1.html` directly, or serve with:

```sh
python3 -m http.server 4550 --bind 127.0.0.1 --directory docs/design/prototypes/apos-uiux
```

Use `?variant=A` or `?variant=B`. The comparison contains the actual before screenshots, two interactive compositions, theme control and explicitly simulated failure states. It works without network requests. Its source and snapshots are throwaway material, not a production implementation.

## Evidence and users' jobs

The UI is a read-only window into controller records, used by the Human to locate a pending decision and by a Lead to inspect why a specific submission is green, red or needs Human attention. It must not become an agent controller.

| Current source | Observed problem / constraint |
| --- | --- |
| `src/ui/page.ts:21` | A 260–340px persistent inbox competes with evidence on every detail view. At 800px it stacks before detail, making phone users traverse notices before the selected Goal. See before desktop/phone screenshots. |
| `src/ui/page.ts:137` | Inbox uses clickable divs; Goals use clickable rows at line 147. Neither supplies native keyboard activation. Notice detail is rendered as raw JSON at line 139, including escaped warning strings. |
| `src/ui/page.ts:31` | Human, blocked and failed share red styling; verified, green, pass, closed and done share green. Ownership and lifecycle read like quality verdicts. |
| `src/ui/page.ts:145` | Seven-column Goal table combines outcome with long budget sentences. It has no search/filter or dedicated phone row composition. |
| `src/ui/page.ts:224` | Package dependency diagram uses fixed SVG dimensions. Assurance is a complete preformatted text block at line 227, while findings and reviews follow further down. |
| `src/ui/page.ts:240` | Gate scope is a small heading, commit truncated to ten characters, every check and log link rendered in one continuous stream. Repeated Goal/package checks are difficult to scan. |
| `src/ui/page.ts:244` | Logs open outside the current Goal in a new tab. Returning to the precise check is a context switch. |
| `src/ui/page.ts:319` | Story is the default detail tab. Immediate status, risk and assurance are in Overview instead. |
| `src/ui/page.ts:344` | Three-second polling reconstructs the UI. Timeline avoids detail polling, but other expanded/focused content can be disrupted. Preserve native expansion/focus in the eventual implementation. |
| `src/ui/read-model.ts:133` | Incomplete journal means partial inbox and no plan. Never calculate an apparently complete plan from a partial set. |
| `src/ui/server.ts:44` | One page and read-only APIs. Keep GET/HEAD, loopback binding, foreign Host rejection and digest-based log access. |

Actual current screenshots are in `/tmp/apos-uiux-redesign-screenshots/` and embedded in the comparison's Before disclosure. Current screenshots use the app's system dark theme; the prototype offers both themes. This is not evidence that the current app lacks a dark theme.

## Complete current screen/state inventory

There is one HTML route `/`, with a `#GOAL-ID` selection. Other “screens” are client views, not backend routes.

| Existing screen / major state | Data / current implementation | Prototype mapping |
| --- | --- | --- |
| Home: Needs you | Snapshot inbox; `page.ts:130`, `app/inbox.ts:8` | A opens here. Human decisions/approvals separate from status/risk notices. B links here. |
| Home: Kế hoạch | Requirement coverage, planned/deferred/sketch/out-of-scope/orphan rows; `page.ts:160`, `read-model.ts:144` | Dedicated Kế hoạch view with source reference disclosures and Goal links. |
| Home: Human / Lead / Done | Holder groups, done initially collapsed; `page.ts:180`, `read-model.ts:15` | Goals view with search and holder selector; zero-match state. |
| Goal Story | Human requirements/acceptance/scope/exclusions, Lead proposal/mapping/cost/risks, per-owner records; `story.ts:22`, `page.ts:260` | Story view with native disclosures, newest-first recorded owner entries. |
| Goal Overview | Lifecycle, budget, package dependencies/attempts, assurance, findings, reviews; `page.ts:214` | Overview leads with actual status/holder, budget, risk, packages and assurance. Dependencies expressed as text for this Solo fixture. |
| Goal Gates | Goal/post-merge/package scopes, commit, warnings, check reasons, new failures, base/delivery logs; `read-model.ts:148`, `page.ts:236` | Separate scope panels; full commit/digest; per-check disclosure and in-context log reader. |
| Goal Timeline | Newest-first clipped event payloads; before-cursor up to 200; `read-model.ts:238`, `page.ts:251` | Event disclosures; Show older snapshot events exposes the remainder of this static capture. |
| Log / source API documents | Digest log route and source-version text route; `server.ts:62`, `server.ts:71` | Log reader implemented; requirement source metadata visible. Full source-version document browsing omitted because the current UI does not link it. |
| Initial loading, empty inbox/groups, no plan requirements, no gate, no proposal/owner entries/findings/reviews | Conditional renderers in `page.ts` | Empty/loading controls plus actual empty findings/reviews. Conditional no-gate/proposal paths retained in source. |
| Controller read failure/stale data; Goal-detail error | `page.ts:126`, `page.ts:329` | Explicit preview selector; stale keeps last snapshot, initial error has no values; retry restores sample. |
| Incomplete/hash-chain/unknown event/home conflict | `read-model.ts:116`, `readonly-journal.ts:43`; migration tests | Incomplete preview labels partial inbox and suppresses plan. Real corrupt fixtures not generated here. |
| Draft, approved, selected, planned, testing, executing, blocked, verified, closed, stopped, legacy | Exhaustive holder mapping, `read-model.ts:15`; overview special notices at `page.ts:221` | Real captured verified Goal shown. Blocker renderer present; other lifecycle states inventoried but not fabricated as recorded examples. |
| Pass / fail / unverifiable / manual-pending / needs-human; timeout, unreadable/digest conflict, 404 log | `server.ts:62`, `read-model.ts:155`; UI and migration tests | Real green/pass fixture plus real earlier red event in timeline; explicit unverifiable preview. Manual-pending/needs-human/timeout not backed by this sample, therefore not claimed as fully exercised. |

Existing tests read: `src/ui/ui.test.ts` and `src/ui/ui-home-migration.test.ts`. They cover holder mapping, partial/corrupt log handling, timeline pagination, safe text rendering, story ownership, loopback/read-only HTTP, migrated logs and same-byte digest verification. They are contracts for implementation continuation, not evidence that this prototype passed a production suite.

## Two approaches and recommendation

**A — Attention → focused detail (recommended).** On open: what needs the Human? A dedicated queue gives the real awaiting-outcome item first, then the risk notice. Goals and Kế hoạch are separate destinations. Opening a Goal removes competing inbox content and defaults to Overview. Gates/logs are one click from the package or detail tabs. Back preserves search, holder filter and list scroll; closing a log restores its expanded check.

**B — Evidence workspace.** Opens directly into gates, with a persistent project/Goal navigator and explicit owner-story and event-history destinations. It favors repeated technical inspection inside one Goal. On narrow screens the explorer folds into Menu. This composition is useful for Leads but gives a Human's pending outcome decision less prominence than A.

A answers the prioritized job with fewer competing regions. B is genuinely a navigator/workspace composition, not a recoloring. Both share accurate record rendering and the same sample, so switching does not change facts.

Questions answered: Needs you → what needs me? Goals → where is the outcome? Kế hoạch → what is covered/excluded? Overview → who holds it and what limits remain? Story → what was given, decided and recorded? Gates → what passed on which exact commit? Timeline → what happened before this result?

## Dataset and guarantees

Generated this branch's existing `scripts/capture-readme-proof.mjs` against the existing `ts-orders` example, stopping at green submission without Human closure or review. Disposable directory: `/tmp/apos-demo-ts-orders-LVvA5a`; journal: `home/projects/v3-repo-c2281f35e5e3`. No owner/controller home was read. The demo's temporary generated script was removed by its own finally block.

Static captures: `snapshot.json`, `detail.json`, `story.json`; all refer to GOAL-001 verified on `427e09427378e620b0b1c6d248e74bfa5972a924`. One package is green, one prior red submit, one awaiting-outcome and one risk notice. Counts render from their respective arrays; assertions bind the Goal status and package count across snapshot/detail. The recorded appetite is 5 attempts per package and 240 wall minutes. The snapshot is labeled static; no elapsed clock is simulated.

The live demo log API returned 404 for externally stored demo artifacts. One unique log body, referenced twice, was independently read from the disposable recorded `logRef` and matched its exact SHA-256; this is labeled offline fixture provenance in the reader. Other log bodies are withheld. `log-bytes.json` contains only matching disposable bytes; rebuilding rechecks them. Do not infer from this that the production log API can access arbitrary paths. The cause is outside the UI-only change and was not repaired.

Green/verified is never renamed “complete” or “safe.” Human outcome is pending; declared shipped-order risk, missing L0 tooling, assurance limits and self-declared agent identity limitations remain available. Full assurance text is preserved verbatim. No invented analytics, live totals, agents, mutation, approval control or stronger security boundary.

Prototype UI uses escaped fixture text. Production must retain `textContent` rendering for all agent-controlled text (`page.ts:1`, `ui.test.ts:284`), native links/buttons, existing API validation and server CSP. Do not transplant throwaway HTML interpolation as a new backend contract.

## Visual system and components

Applied design-taste APP SCREEN branch, full app reference, ui-ux-pro-max keyboard/focus guidance and prototype UI branch. App draw offered data-terminal, framed-sheet and achromatic-ledger. Chosen framed-sheet, seed **2075709874**, no redraw. Face: a restrained blue-grey controller frame, embedded IBM Plex Sans 400/500/600; system monospace for commit IDs only. The second face is deliberately system mono to avoid unnecessary embedded font weight. APOS's simple A/gate mark and scope sit in the shell. Its signature element is the scope + exact commit + check + recorded digest chain.

| Role | Tokens / behavior |
| --- | --- |
| Canvas/sheet | `#f1f5f5` frame, white sheet, `#e1e6e7` rules; neutral `#171717` / `#222` dark mode. No ornamental animation or resting shadows. |
| Text | 14px body, 12px metadata, 16px section, 24px title / 22px phone. Metadata `#586266`; dark `#b9bfbf`. |
| Geometry | 24px shared gutter; 200px A navigation / 280px B explorer; 16px sheet radius, 8px panels, 6px controls. At 1280: 1280 − 200 − 8 − 48 = 1024 content pixels. |
| Status | Green only for recorded green/pass/verified/covered; muted ownership/lifecycle; red for fail; amber for unverifiable/manual/needs-human and risk notices. Every color also has a text label. |
| Evidence | Full commit and SHA-256 readable/wrappable; grouped scope headings; each native check disclosure exposes reason, failures, base/delivery role, exit and timeout. |
| Narrow navigation | Below 900px labeled menu, one content region, 44px targets; phone rows recompose instead of squeezing seven columns. |
| Accessibility | Native controls, visible 3px focus ring, current navigation labels, status/alert messages, no motion; keyboard arrows compare concepts outside fields. Outer review chrome uses Orca theme tokens with fallbacks; palette scoped inside app. |

## Review, checks, limitations and rollout

Browser QA used Orca locally at 1280×900, 768×1024 and 390×844. Sixty combinations of both compositions, all main views/detail tabs and six exceptional preview states passed “one h1 / no page overflow.” Exercised search matching/no-results, holder filtering, plan→Goal, story expansion, check→log→check restoration, older snapshot history, Menu with Enter then Tab, both concepts and dark mode. Focus moved to Needs you after keyboard-opening Menu; outline remained visible. Reduced-motion preference was emulated: true, zero animations. Browser console was empty.

Screenshot critique/fix: separated awaiting-outcome from risk instead of putting both in a notice list; reduced phone review chrome; restored focus and expanded-check context; made full commit wrap instead of widening the page. Reviewed actual desktop, intermediate and phone renders. Compared against the persistent inbox and raw JSON current UI. Final taste inspector: **0 FAIL / 0 WARN** at 1440/768/390, actual embedded font loaded. Initial inspector wrapper/font failures were fixed; Chrome required a local `--no-sandbox` wrapper for this environment, not a project dependency change.

Scoped omissions: no busy multi-Goal/Multi-WP fixture, complex dependency SVG replacement, post-merge example, full source document view, manual/exception flows, legacy/stopped/closed snapshots, true asynchronous race/stale refresh handling or real before-cursor pagination. The static preview shows their place in the design without claiming production parity. Screen-reader behavior and zoom at 200% remain implementation QA. Label language intentionally keeps current English navigation and Vietnamese story/assurance terms; status/ID strings remain exact API values. A localization decision can follow owner review.

Unknowns needing follow-up evidence: whether owner prefers A's triage home or B's always-present Goal context; usability under a large real project; which manual check descriptions need special summaries; the demo's external artifact 404 behavior. None blocks a visual review or warrants expanding authority.

After owner review, rewrite only `src/ui/page.ts` presentation and its focused UI tests on this item, consuming the same read models/routes and preserving the existing server boundaries. Verify keyboard/mobile/error cases and digest/partial-state tests. Roll back by reverting that UI-only commit; no migrations, data writes, new services or dependency rollback. This prototype has not been promoted, pushed, shared publicly or submitted as a PR.
