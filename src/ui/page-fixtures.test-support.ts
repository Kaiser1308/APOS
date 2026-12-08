import type { ServerResponse } from 'node:http';

export const commit = 'a'.repeat(40),
  digest = 'b'.repeat(64);
const at = '2026-12-03T10:00:00.000Z';
export const row = (id: string, status = 'verified', holder = 'human') => ({
  id,
  outcome: id === 'GOAL-A' ? 'Cancel old orders <script>window.injected=true</script>' : 'Inventory reconciliation',
  status,
  holder,
  mode: 'multi-wp',
  legacy: status === 'legacy',
  packages: { green: 2, total: 2 },
  attempts: 1,
  elapsedMinutes: 12,
  appetite: { maxAttempts: 5, maxWallMinutes: 240 },
  lastEventAt: at,
});
export const goals = [row('GOAL-A'), row('GOAL-B', 'executing', 'lead'), row('GOAL-ARCHIVE', 'legacy', 'done')];
export const snapshot = {
  readAt: at,
  lastEventAt: at,
  goals,
  inbox: [
    { goalId: 'GOAL-A', kind: 'awaiting-outcome', detail: 'gate green on ' + commit },
    { goalId: 'GOAL-A', kind: 'notice', detail: JSON.stringify({ warnings: ['Declared risk: old rule has no test'] }) },
  ],
  plan: {
    goals: [],
    requirements: [
      {
        id: 'R-1',
        text: 'Cancel old orders',
        goalId: 'GOAL-A',
        status: 'covered',
        sourcePath: '/sample/brief.md',
        sourceSha256: digest,
      },
    ],
  },
};
export const gate = {
  scope: 'WP-1',
  gateId: 'GATE-ONE',
  commit,
  result: 'green',
  at,
  warnings: ['Declared risk: old rule has no test'],
  checks: [
    {
      checkId: 'CHK-1',
      status: 'pass',
      reason: 'exit 0 on delivery',
      newFailures: [],
      logs: [{ role: 'delivery', logSha256: digest, exitCode: 0, timedOut: false }],
    },
  ],
};
export const detail = (id: string) => ({
  ...goals.find(g => g.id === id),
  id,
  requirementCount: 1,
  packageList: [
    {
      id: 'WP-1',
      status: 'green',
      owner: 'owner-one',
      outcome: 'Parse orders',
      dependencies: [],
      attempts: 1,
      findings: [],
    },
    {
      id: 'WP-2',
      status: 'green',
      owner: 'owner-two',
      outcome: 'Integrate orders',
      dependencies: ['WP-1'],
      attempts: 0,
      findings: [],
    },
  ],
  findings: [],
  reviews: [],
  gates: [gate],
  assuranceText: 'No L0 tool. Criteria and tests may be insufficient. Human confirmation is not a security boundary.',
  timeline: {
    events: [{ id: 'EV-2', type: 'verified', at, data: '<img src=x onerror=window.injected=true>' }],
    nextBefore: 'EV-2',
  },
});
export const story = {
  goal: { outcome: 'Orders', requirements: [], acceptance: [], scope: [], exclusions: [] },
  owners: [],
};
export function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
export function routes(url: URL, res: ServerResponse) {
  if (url.pathname === '/api/snapshot') return json(res, snapshot);
  if (url.pathname.includes('/gate-log/')) {
    res.writeHead(409);
    res.end('log does not match its recorded digest');
    return;
  }
  if (url.pathname.includes('/source/')) {
    res.end('# Original Human brief\n<script>window.injected=true</script>');
    return;
  }
  if (url.pathname.endsWith('/story')) return json(res, story);
  const id = url.pathname.split('/')[3];
  if (url.searchParams.has('before'))
    return json(res, { timeline: { events: [{ id: 'EV-1', type: 'goal-drafted', at, data: 'original' }] } });
  return json(res, detail(id));
}
