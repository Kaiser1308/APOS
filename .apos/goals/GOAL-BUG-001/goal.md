# GOAL-BUG-001 v1: Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt

Status: executing

```json
{
  "id": "GOAL-BUG-001",
  "version": 1,
  "outcome": "Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt",
  "source": {
    "path": "bug-report",
    "sha256": "fb5be87dfd81d6acc0df849c81ac6c20d8122a6aa5669edbc24a557c5e406900",
    "capturedAt": "2026-12-07T10:08:52.645Z",
    "origin": "human"
  },
  "requirements": [
    {
      "id": "R-1",
      "sourceSpan": "bug report",
      "text": "Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt",
      "disposition": "acceptance"
    }
  ],
  "scope": [
    "src/cli/close-layers.test.ts"
  ],
  "exclusions": [],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt",
      "requirementIds": [
        "R-1"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHK-1"
      ],
      "given": "Một Goal đã verified có test L2 đã khóa, setup được pin không có L2 trong floor close và thực thi trên đúng commit cần đóng.",
      "when": "Chạy outcome close với test khóa được báo đỏ, bị bỏ qua, mất ID hoặc không có báo cáo đọc được.",
      "then": "APOS chạy và kiểm đủ test đã khóa dù lớp nằm ngoài floor, ghi đúng kết quả trên commit cần đóng, từ chối outcome closed khi bằng chứng thiếu hoặc không đạt; test khóa đạt thì đường đóng hợp lệ vẫn qua."
    }
  ],
  "checks": [
    {
      "id": "CHK-1",
      "kind": "command",
      "command": "npm test -- src/cli/close-layers.test.ts src/cli/post-merge-lock.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 600000,
      "env": {}
    }
  ],
  "dependencies": [],
  "priority": 1,
  "kind": "bugfix",
  "reproHint": "src/cli/close-layers.test.ts"
}
```
