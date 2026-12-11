// Test-only probe; config.json must identify an already initialized disposable fixture.
// No production hooks; this script intentionally aborts a child and alters fixture-file ACLs.
import { spawnSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
const c=JSON.parse(readFileSync(process.argv[2],'utf8'));
const root=resolve(c.fixtureRoot), journal=resolve(c.journal), database=resolve(c.database);
const inside=(dir,p)=>{const r=relative(dir,p);return r!==''&&!r.startsWith('..')&&!isAbsolute(r)};
assert(inside(resolve(tmpdir()),root),'fixtureRoot must be a dedicated child of the OS temp directory');
assert(inside(root,journal)&&inside(root,database),'journal and database must be inside fixtureRoot');
assert(Array.isArray(c.cliPrefix)&&Array.isArray(c.writerArgs)&&Array.isArray(c.readArgs)&&Array.isArray(c.negativeArgs));
assert(c.expectedNote && c.marker && inside(root,resolve(c.marker)));
const marker=resolve(c.marker), preload=join(root,'abort-preload.cjs'), scratch=join(root,'permission-control.tmp');
assert(!existsSync(marker),'marker must not exist initially');
const run=(args,extra={})=>spawnSync(process.execPath,[...c.cliPrefix,...args],{encoding:'utf8',timeout:30000,env:{...process.env,...c.env,NODE_OPTIONS:'',...extra}});
const indexed=id=>{const db=new DatabaseSync(database,{readOnly:true});try{return db.prepare('SELECT COUNT(*) AS n FROM events WHERE id = ?').get(id).n}finally{db.close()}};
const rowCount=()=>{const db=new DatabaseSync(database,{readOnly:true});try{return db.prepare('SELECT COUNT(*) AS n FROM events').get().n}finally{db.close()}};
const lines=()=>readFileSync(journal,'utf8').trim().split('\n').map(JSON.parse);
const idSet=()=>new Set(lines().map(x=>x.event.id));
let restore=()=>{};
try {
 assert.equal(run(c.readArgs).status,0,'public fixture read must succeed first');
 writeFileSync(scratch,'readable\n');
 if(process.platform==='win32'){
  const who=spawnSync('whoami',['/user','/fo','csv','/nh'],{encoding:'utf8'});assert.equal(who.status,0,who.stderr);const sid=who.stdout.match(/S-1-(?:\d+-)+\d+/)?.[0];assert(sid,'could not find user SID');
  const acl=(file,...args)=>{const p=spawnSync('icacls',[file,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stdout+' '+p.stderr)};
  // Snapshot each DACL before changing either file; restore both even on a partial failure.
  const records=[journal,scratch].map((file,i)=>{const snap=join(root,`acl-before-${i}.txt`);acl(file,'/save',snap);return {file,snap}});
  restore=()=>{const failures=[];for(const {file,snap} of records){try{acl(dirname(file),'/restore',snap)}catch(e){failures.push(e)}}for(const [i,{file,snap}] of records.entries()){try{const check=join(root,`acl-after-${i}.txt`);acl(file,'/save',check);assert.deepEqual(readFileSync(check),readFileSync(snap),'DACL snapshot differs after restore')}catch(e){failures.push(e)}}if(failures.length)throw new AggregateError(failures,'DACL restore verification failed')};
  acl(journal,'/deny',`*${sid}:(W)`);acl(scratch,'/deny',`*${sid}:(W)`);
 } else {
  assert(process.getuid&&process.getuid()!==0,'POSIX control requires non-root');
  const journalMode=statSync(journal).mode&0o7777,scratchMode=statSync(scratch).mode&0o7777;
  restore=()=>{chmodSync(journal,journalMode);chmodSync(scratch,scratchMode);assert.equal(statSync(journal).mode&0o7777,journalMode);assert.equal(statSync(scratch).mode&0o7777,scratchMode)};
  chmodSync(journal,0o444);chmodSync(scratch,0o444);
 }
 const denied=p=>{try{const fd=openSync(p,'a');closeSync(fd);return false}catch(e){if(!['EACCES','EPERM'].includes(e.code))throw e;return true}};
 assert(denied(scratch)&&denied(journal),'OS append-denial control did not occur');const before=readFileSync(journal,'utf8'), rowsBefore=rowCount();const no=run(c.writerArgs);assert.notEqual(no.status,0,'CLI must reject permission denied');assert.match(no.stderr,/EACCES|EPERM|permission|denied/i);assert.equal(readFileSync(journal,'utf8'),before);assert.equal(rowCount(),rowsBefore);console.log(JSON.stringify({check:'permission-positive',platform:process.platform,status:no.status,stderr:no.stderr.trim(),journalUnchanged:true}));
 restore();restore=()=>{};const fd=openSync(scratch,'a');closeSync(fd);const journalFd=openSync(journal,'a');closeSync(journalFd);console.log(JSON.stringify({check:'permission-negative-allowed-and-acl-restored',platform:process.platform}));
 writeFileSync(preload,`const fs=require('node:fs'),path=require('node:path'),{syncBuiltinESMExports}=require('node:module');const open=fs.openSync,close=fs.closeSync,sync=fs.fsyncSync,seen=new Set();fs.openSync=function(p,...a){const fd=open.call(this,p,...a);if(typeof p==='string'&&path.resolve(p)===process.env.TARGET_JOURNAL&&a[0]==='a')seen.add(fd);return fd};fs.closeSync=function(fd,...a){seen.delete(fd);return close.call(this,fd,...a)};fs.fsyncSync=function(fd){const value=sync.call(this,fd);if(seen.has(fd)){fs.writeFileSync(process.env.CRASH_MARKER,'fsync-returned');process.abort()}return value};syncBuiltinESMExports();`);
 const nohit=run(c.negativeArgs,{NODE_OPTIONS:`--require="${preload}"`,TARGET_JOURNAL:join(root,'not-the-journal'),CRASH_MARKER:marker});assert.equal(nohit.status,0,nohit.stderr);assert(!existsSync(marker),'wrong target must not trigger injection');console.log(JSON.stringify({check:'crash-negative-wrong-target',status:nohit.status}));
 const ids=idSet();const opts={NODE_OPTIONS:`--require="${preload}"`,TARGET_JOURNAL:journal,CRASH_MARKER:marker};const hit=run(c.writerArgs,opts);assert.notEqual(hit.status,0,'writer did not die');assert.equal(readFileSync(marker,'utf8'),'fsync-returned');const added=lines().filter(x=>!ids.has(x.event.id));assert.equal(added.length,1,'one newly written event expected');const event=added[0].event;assert.equal(event.data.note,c.expectedNote);assert.equal(indexed(event.id),0);console.log(JSON.stringify({check:'crash-positive',status:hit.status,signal:hit.signal,eventId:event.id,at:event.at,sqliteBefore:0}));
 const recovery=run(c.readArgs);assert.equal(recovery.status,0,recovery.stderr);assert.equal(indexed(event.id),1);console.log(JSON.stringify({check:'replay',status:recovery.status,eventId:event.id,sqliteAfter:1}));
} finally {restore();rmSync(scratch,{force:true});}
