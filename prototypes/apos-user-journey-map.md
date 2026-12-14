# Throwaway journey prototype — v1

Question: can a nontechnical owner understand current position, cause, responsibility, one next task and its consequence from one screen? Current UI is organized around app sections (Overview/Story/Gates/Timeline), requiring the owner to reconstruct the workflow. This prototype organizes those same facts around the next user task instead.

Three independent synthetic starting snapshots share one composition. They are not a single fabricated production history. No production imports, state, network, persistence or commands. Production remains read-only and real Human choices are recorded through CLI.

| State / owner's question | See / main affordance | Next / domain mapping | Limit |
|---|---|---|---|
| New request: what am I approving? | Outcome, included/excluded requirements, budget / Read request | Review → explain CLI recording → simulate approve | draft → approved requires current spec and approved appetite; simulation supplies explicit synthetic values |
| Approved: has it started? | Approved does not mean selected / Review start choice | Explain CLI → simulate select → team handoff | approved → selected; plan approval and test lock are still future, not marked done |
| Red check: what must I do? | Concrete failed duplicate-receipt example; team owns next action / Follow required fix | Team fixes → resubmits → APOS checks | Goal remains executing; package red/submitted. Owner is not asked to approve broken evidence |
| Retry: did the fix work? | Same requirements, exact test context retained / Receive illustrative check result | Pass → verified; fail → rework loop | Solo path with green controller gate; no package-green shortcut for Multi-WP. Repeated red beyond synthetic budget blocks, no silent override |
| Verified: may I close? | Requirements have evidence; outcome still pending; baseline caveat / Review result and limits | Explain required close-stage check → simulated check → final choice | verified is not closed; close gate must match verified commit on pinned setup |
| Final judgment: does it fit my real use? | Caveat and consequence / Explain where choice is recorded | CLI simulation close / revise / stop | close only after synthetic close gate pass; outcome-revised returns to draft; stop is not completion |
| Partial / out of scope / stopped | Explicit missing or excluded text, no percentage or blanket completion / Inspect reason or restart | Context remains available | Future steps never treated completed; missing records would be unknown, not inferred done |

Sources: `src/domain/transitions.ts` goal-approved/selected, package-gate-recorded, verified, close-gate-recorded, outcome-accepted/revised/stopped; `src/app/verification.ts` controller-only verification and final outcome; `src/domain/close-gate.ts` pinned close-stage conditions; current A shell in `src/ui/page-styles.ts`. Read-model criterion assurance corrections stay untouched; the prototype uses explicitly synthetic prepared evidence, not a new general proof algorithm.

Hierarchy: outer prototype notice → independent scenario tabs → stable outcome → four-stage orientation with current/future/not-completed semantics → current cause and named next person → one primary task → consequence → secondary evidence, full synthetic assurance and technical mapping. Navigation history is in memory with back/forward/restart. Pure transition module is separate from DOM rendering.

No verdict that the design is validated until the owner tries it. Retain source locally under `prototypes/`; no production commit, PR change or integration in this dispatch.
