import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ToolRunner, notRunnable } from './layer-runner.js';
import type { LayerSpec } from '../domain/project-setup.js';

const tool: LayerSpec = { id: 'metric', command: '', format: 'metric', metric: 'score' };

it('refuses single-quoted template data under the Windows policy before checkout', () => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...descriptor, value: 'win32' });
  try {
    const runner = new ToolRunner('.', {
      artifactRoot: '.',
      workspaces: {
        checkout: () => {
          throw new Error('unexpected checkout');
        },
      },
    });
    for (const command of ["tool '{changed}'", "tool '{report}'", "tool '{apos}/file'"]) {
      expect(notRunnable(runner.run('head', tool, command, '.', { changed: ['đổi tên.ts'] }).exec)).toContain(
        'unsafe template',
      );
    }
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
  }
});

it.runIf(process.platform === 'win32')('Windows shell preserves double-quoted inputs and rejects single quotes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-win-template-'));
  try {
    writeFileSync(
      join(dir, 'tool.cjs'),
      'const fs = require("fs"); fs.writeFileSync(process.argv[2], JSON.stringify({score: process.argv[3] === "đổi tên.ts" && fs.existsSync(process.argv[4]) ? 100 : 0}));',
    );
    const runner = new ToolRunner(dir, {
      artifactRoot: join(dir, 'artifact space'),
      workspaces: { checkout: () => ({ path: dir, dispose: () => {} }) },
    });
    const vars = { changed: ['đổi tên.ts'] };
    const good = runner.run('head', tool, 'node tool.cjs "{report}" "{changed}" "{apos}"', '.', vars);
    expect(good.exec.exitCode).toBe(0);
    expect(good.report).toMatchObject({ kind: 'metric', value: 100 });
    const bad = runner.run('head', tool, 'node tool.cjs "{report}" \'{changed}\' "{apos}"', '.', vars);
    expect(notRunnable(bad.exec)).toContain('unsafe template');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
