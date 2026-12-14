# WP-MAIN v3: Giải thích appetite wall-clock bằng các khoảng chờ được ghi rõ, không suy giờ làm việc.

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-192",
  "goalVersion": 2,
  "version": 3,
  "owner": "lead",
  "outcome": "Giải thích appetite wall-clock bằng các khoảng chờ được ghi rõ, không suy giờ làm việc.",
  "scope": [
    "Ghi, replay và hiển thị khoảng chờ tường minh cho Goal và package; triển khai reader-first theo thiết kế đã duyệt."
  ],
  "exclusions": [
    "Pause appetite; đo productive hours; suy wait từ im lặng; sửa test lock hoặc journal cũ; tự động nhận diện mọi wait; thay mapping package hoặc select warning #190."
  ],
  "dependencies": [],
  "interfaces": [
    "EXEC-192@v6"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Ghi biên chờ tường minh và kiểm đầu vào",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-2",
      "text": "Correlation, retry và cạnh tranh",
      "goalAcceptanceId": "AC-2",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-3",
      "text": "Union theo kỳ và occurrence",
      "goalAcceptanceId": "AC-3",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-4",
      "text": "Không chắc chắn và dữ liệu lịch sử",
      "goalAcceptanceId": "AC-4",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-5",
      "text": "Báo cáo CLI và UI khi có wait",
      "goalAcceptanceId": "AC-5",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-6",
      "text": "Wait không đổi chính sách appetite",
      "goalAcceptanceId": "AC-6",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-7",
      "text": "Reader-first, stream và rollback",
      "goalAcceptanceId": "AC-7",
      "checkIds": [
        "CHK-NEW"
      ]
    },
    {
      "id": "AC-8",
      "text": "Giữ comparator và policy trên lịch sử không wait",
      "goalAcceptanceId": "AC-8",
      "checkIds": [
        "CHK-KEEP"
      ]
    },
    {
      "id": "AC-9",
      "text": "Giữ show/list JSON và detail cũ trên lịch sử không wait",
      "goalAcceptanceId": "AC-9",
      "checkIds": [
        "CHK-KEEP"
      ]
    },
    {
      "id": "AC-10",
      "text": "Checklist rollout operator",
      "goalAcceptanceId": "AC-10",
      "checkIds": [
        "CHK-MANUAL"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
  "paths": [
    "src/domain/wait*.ts",
    "src/domain/transitions.ts",
    "src/domain/unknown-events.ts",
    "src/domain/event-stream.ts",
    "src/app/wait*.ts",
    "src/app/events.ts",
    "src/store/journal.ts",
    "src/store/readonly-journal.ts",
    "src/store/wait*.ts",
    "src/ports/goal-repository.ts",
    "src/cli/commands/wait*.ts",
    "src/cli/commands/goal.ts",
    "src/cli/commands/events.ts",
    "src/cli/context.ts",
    "src/cli.ts",
    "src/ui/read-model.ts",
    "src/ui/server.ts",
    "src/ui/page-detail.ts",
    "src/ui/page-client.ts",
    "src/ui/page-elements.ts",
    "src/ui/wait*.ts",
    "src/e2e/issue-192-*.ts",
    "src/ui/issue-192-*.test.ts",
    "src/domain/wait*.test.ts",
    "src/app/wait*.test.ts",
    "src/store/wait*.test.ts",
    "src/cli/*wait*.test.ts",
    "schemas/events-v1.schema.json",
    "docs/guide.md",
    "docs/design/appetite-wait-accounting.md",
    "docs/drafts/issue-192/**",
    ".apos/goals/GOAL-192/tests.json",
    "src/__snapshots__/cli-help/root.txt"
  ],
  "stubPaths": []
}
```
