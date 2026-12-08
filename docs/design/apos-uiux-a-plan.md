# Approved APOS Attention-first implementation plan

Owner approved A in Home (“theo đề xuất”). Follow-up specification: `/tmp/apos-uiux-a-implementation.md`. Design source stays on commit `676d8c8`; production branch starts at fresh `origin/main` `fa35f4c`. This plan executes inline without helper workers.

## Constraints and seams

Keep the existing one-page, in-memory HTML build and all GET APIs, Host/path/digest boundaries, read models and CLI behavior. Use native DOM/textContent for agent data; no framework, dependencies, remote assets, sample data or approval controls in production. All non-test modules stay under 400 lines. Keep existing tests unchanged.

- `page.ts`: document composition only.
- `page-styles.ts`: responsive A frame, neutral ownership/lifecycle, semantic results, contrast/focus.
- `page-elements.ts`: safe DOM helpers and reusable facts/feedback.
- `page-home.ts`: Needs you, searchable holder-grouped Goals/archive, requirement plan.
- `page-detail.ts`: Overview/Story/Gates/Timeline and source/log readers.
- `page-client.ts`: route, load generations, refresh/pagination, scroll/focus/disclosure context.
- `page-browser.test-support.ts`, `page-browser.test.ts`: dependency-free real Chromium protocol harness and user flows against controlled HTTP responses; browser availability is explicit.

## Ordered work

- [x] Add executable browser regression tests for triage→Goal→gate/log→return, search/filter/archive/plan/source, hostile text and refused logs; observe RED on current UI.
- [x] Implement native controls and A layout consuming unchanged contracts; observe GREEN.
- [x] Add delayed-response regression tests before implementing load generations and refresh recovery; verify old Goal/story/log/history responses cannot overwrite current selection, and errors preserve last-good evidence with explicit timestamps.
- [x] Cover multi-WP dependency relationships as a responsive textual graph/list (all dependencies retained), all lifecycle labels, empty/partial and historical/manual states. Existing reducers remain authoritative.
- [x] Run focused browser + existing UI/migration tests, type/build/lint/dependency/format checks once final code stabilizes.
- [x] Browser-inspect production UI using disposable fixture at 1280/768/390, keyboard, reduced motion, dark/light and 200% zoom; fix screenshot regressions and retain evidence.
- [ ] Commit, push focused PR without merge; record frozen SHA, one current CI snapshot, local evidence/limits/rollback in `/tmp/apos-uiux-a-implementation-report.md`.

## Verification rationale

Browser regressions exercise delivered HTML and native DOM controls, not source-string trivia. Controlled HTTP responses earn their use for deterministic stale-response/error reproduction; existing integration tests continue checking real journal/server security and read model behavior. No locked assertion is weakened. Production APIs and journal formats do not change. Rollback is a revert of UI-only commits.
