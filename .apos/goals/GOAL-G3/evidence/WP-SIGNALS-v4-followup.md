# WP-SIGNALS v4 follow-up evidence

apos-core: e584144aec5c5784

reviewedHead: f3b60bcdfb8c6bee79c53d9820704e6d904785c9

The Lead reported that the controller gate dependency setup was fixed in APOS main by PR #37, commit `a798755`, and that the controller is running the new build. This addresses the environmental blocker documented in `WP-SIGNALS-v4-a1.md`; that earlier report remains an accurate record of the failed run. No package code, package.json, gate code, fixtures, or test oracles were changed in this follow-up.

The final implementation and acceptance evidence remain as documented in `WP-SIGNALS-v3-a1.md` and `WP-SIGNALS-v4-a1.md`: real Orca 1.4.265 worker-show and inbox fixtures cover the approved input-attention and matching-question signals; captured escalations cover stop and quota; the draft JSON path is tested without screen-text matching. A real nonempty PTY draft and `turn_start_unobserved` were not reproduced and remain documented with the pinned Orca source, as permitted by the approved contract.

Verification at reviewedHead: `git diff b84d131 HEAD --check` exited 0; `npx vitest run src/runtime/orca/signals.test.ts src/runtime/orca/adapter.test.ts` exited 0 (41 tests); `npm run check` exited 0 (60 files, 407 tests). Read-only inspection of the installed `dist/app/gate-workspace.js` confirms it links matching node_modules or executes npm ci as appropriate. This worker has not independently run the controller gate, so its eventual CHK-2 result is unverified. The controller must run its own gate on the report commit.

## Remaining

none within the worker package; the controller gate remains pending.
