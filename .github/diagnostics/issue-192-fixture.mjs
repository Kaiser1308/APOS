// Build a disposable selected Goal and emit input for issue-192-controls.mjs.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const root=mkdtempSync(join(tmpdir(),'apos192-windows-diag-'));
const repo=join(root,'repo'), homeRoot=join(root,'home');mkdirSync(repo);
const initGit=spawnSync('git',['init','-q',repo],{encoding:'utf8'});assert.equal(initGit.status,0,initGit.stderr);
const bin=resolve(process.env.APOS_DIAG_BIN ?? 'dist/cli.js');
const env={...process.env,APOS_HOME:homeRoot,NODE_OPTIONS:''};
const run=(...args)=>spawnSync(process.execPath,[bin,'--repo',repo,...args],{encoding:'utf8',env,timeout:30000});
for(const args of [['init'],['goal','list','--json']]){const result=run(...args);assert.equal(result.status,0,result.stderr)}
const home=join(homeRoot,'projects',readdirSync(join(homeRoot,'projects'))[0]);
mkdirSync(join(home,'events'),{recursive:true});mkdirSync(join(home,'sources','GOAL-001'),{recursive:true});
const source=readFileSync('src/e2e/issue-192-fixture.test-support.ts','utf8');
const match=source.match(/const history =\s*('[^\n]*');/);assert(match,'fixture history missing');
// Static, repository-owned fixture string; no values from external input.
const history=Function('return '+match[1])();
const journal=join(home,'events','GOAL-001.jsonl');writeFileSync(journal,history);
writeFileSync(join(home,'sources','GOAL-001','v1.md'),'# QR check-in\n\nA valid QR code creates exactly one check-in.\n');
const selected=run('goal','list','--json');assert.equal(selected.status,0,selected.stderr);assert(JSON.parse(selected.stdout).some(x=>x.id==='GOAL-001'&&x.status==='selected'));
const initialize=run('events','--since','0','--initialize','--json');assert.equal(initialize.status,0,initialize.stderr);
const note='diagnostic-crash';const config={fixtureRoot:root,journal,database:join(home,'state.sqlite'),marker:join(root,'marker'),env:{APOS_HOME:homeRoot},cliPrefix:[bin,'--repo',repo],readArgs:['goal','list','--json'],writerArgs:['decision','record','GOAL-001','--note',note],negativeArgs:['decision','record','GOAL-001','--note','diagnostic-wrong-target'],expectedNote:note};
const configPath=resolve(process.argv[2]);writeFileSync(configPath,JSON.stringify(config,null,2));console.log('Fixture prepared under system temp; selected Goal and stream initialization verified.');
