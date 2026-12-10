import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const skill = (role: string) => readFileSync(`skills/apos-${role}/SKILL.md`, 'utf8');

it('directs a worker choosing a better implementation within the package contract', () => {
  const worker = skill('worker');
  expect(worker).toMatch(/better algorithm[\s\S]*within[\s\S]*paths[\s\S]*interfaces/i);
  expect(worker).toMatch(/acceptance[\s\S]*locked tests[\s\S]*unchanged/i);
});

it('routes a cross-package interface change to the Lead with evidence', () => {
  const worker = skill('worker');
  const lead = skill('lead');
  expect(worker).toMatch(/cross-package[\s\S]*Lead[\s\S]*evidence/i);
  expect(lead).toMatch(/cross-package[\s\S]*package revise[\s\S]*re-gat/i);
});

it('routes changed WHAT and locked test revisions without bypassing authority', () => {
  const lead = skill('lead');
  expect(lead).toMatch(/WHAT[\s\S]*intent_gap/);
  expect(lead).toMatch(/Tester[\s\S]*tests revise/);
  expect(lead).toMatch(/Solo[\s\S]*retain the lock and escalate/i);
  expect(lead).toMatch(/exact commit[\s\S]*gate/i);
  expect(skill('worker')).toMatch(/Never run a Human command/);
});

it('keeps long commands to one bounded run and points the checking roles to that rule', () => {
  const core = readFileSync('skills/apos-core/SKILL.md', 'utf8');
  expect(core).toMatch(/## Long commands and output[\s\S]*timeout 900[\s\S]*tail -60/);
  expect(core).toMatch(/yield_time_ms[\s\S]*30000/);
  for (const role of ['tester', 'reviewer', 'qa'])
    expect(skill(role)).toMatch(/Long commands and output[\s\S]*_core\/execute\.md/);
});
