# WP-MAIN v1: Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-BUG-001",
  "goalVersion": 1,
  "version": 1,
  "owner": "lead",
  "outcome": "Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt",
  "scope": [
    "src/cli/close-layers.test.ts"
  ],
  "exclusions": [],
  "dependencies": [],
  "interfaces": [
    "EXEC-BUG-001@v1"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHK-1"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
  "stubPaths": [
    "src/cli/close-layers.test.ts"
  ]
}
```
