# EXEC-BUG-001 v1: solo-direct

The Tester adds a test that reproduces the bug and is red on the code as it is; it is locked. The Worker then fixes the code until that test and the rest are green

```json
{
  "id": "EXEC-BUG-001",
  "version": 1,
  "goalId": "GOAL-BUG-001",
  "goalVersion": 1,
  "mode": "solo-direct",
  "approach": "The Tester adds a test that reproduces the bug and is red on the code as it is; it is locked. The Worker then fixes the code until that test and the rest are green",
  "risks": [
    "The test passes for another reason than the bug, or the fix reaches past the bug"
  ],
  "baseCommit": "6248effcd7535ae567bd5a8f5aff0112df3f6319",
  "sourceSha256": "fb5be87dfd81d6acc0df849c81ac6c20d8122a6aa5669edbc24a557c5e406900",
  "rationale": "A bug is one small change: one Tester commit with the test, one Worker commit with the fix",
  "sharedPaths": [],
  "stubPaths": [
    "src/cli/close-layers.test.ts"
  ],
  "acceptanceMapping": [
    {
      "acceptanceId": "AC-1",
      "verification": "locked reproduction test: red on the base commit, green on the delivery"
    }
  ],
  "verificationStrategy": "the locked reproduction test, then the Goal check and the layers of the stage"
}
```
