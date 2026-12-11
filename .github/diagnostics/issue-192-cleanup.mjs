import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(JSON.parse(readFileSync(process.argv[2],'utf8')).fixtureRoot);
const rel=relative(resolve(tmpdir()),root);
assert(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(root).startsWith('apos192-windows-diag-'));
rmSync(root,{recursive:true,force:false,maxRetries:3,retryDelay:250});
console.log('Disposable fixture removed.');
