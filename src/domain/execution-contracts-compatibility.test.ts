import { expect, it } from 'vitest';
import { parseAppetite, parseExecutionProposal, proposalRationale } from './contracts.js';
import { approval, proposal } from './fixtures.test-support.js';

it.each(['solo-direct', 'solo-phased', 'multi-wp'] as const)('round-trips the %s execution contract', mode => {
  const input = { ...proposal, mode, rationale: 'one delivery strategy', baseCommit: 'A'.repeat(40) };
  expect(parseExecutionProposal(JSON.parse(JSON.stringify(input)))).toEqual(input);
  expect(proposalRationale(input)).toBe('one delivery strategy');
  expect(proposalRationale({ ...input, rationale: undefined })).toBe(proposal.splitRationale);
});

it.each([
  [{ overrunPolicy: 'stop', maxSpendUsd: 15 }, 'stop'],
  [{ overrunPolicy: 'stop', overrun: 'ask' }, 'ask'],
  [{}, 'ask'],
] as const)('normalizes legacy appetite %j without changing its JSON contract', (legacy, overrun) => {
  const { overrun: _overrun, ...budget } = approval.appetite;
  void _overrun;
  expect(parseAppetite({ ...budget, ...legacy })).toEqual({ ...budget, overrun });
});

it.each([undefined, 0, -1, 1.5])('rejects proposal version %s at the existing path', version => {
  expect(() => parseExecutionProposal({ ...proposal, version })).toThrow(/version/);
});
