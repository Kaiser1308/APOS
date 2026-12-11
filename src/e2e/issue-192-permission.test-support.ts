import { spawnSync } from 'node:child_process';
import { chmodSync, closeSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const windowsAcl =
  "param([Parameter(Mandatory=$true)][ValidateSet('protect','save','deny','restore','verify')][string]$Mode,\n      [Parameter(Mandatory=$true)][string]$FilePath,\n      [Parameter(Mandatory=$true)][string]$Snapshot,\n      [string]$Sid)\n$ErrorActionPreference = 'Stop'\n$section = [System.Security.AccessControl.AccessControlSections]::Access\nif ($Mode -eq 'protect') {\n  $acl = Get-Acl -LiteralPath $FilePath\n  $acl.SetAccessRuleProtection($true, $true)\n  Set-Acl -LiteralPath $FilePath -AclObject $acl\n  $check = Get-Acl -LiteralPath $FilePath\n  if (-not $check.AreAccessRulesProtected) { throw 'DACL protection not applied' }\n  if (@($check.Access | Where-Object { $_.IsInherited }).Count -ne 0) { throw 'DACL still has inherited ACEs' }\n} elseif ($Mode -eq 'save') {\n  $acl = Get-Acl -LiteralPath $FilePath\n  if (-not $acl.AreAccessRulesProtected) { throw 'DACL is not protected before snapshot' }\n  $sddl = $acl.GetSecurityDescriptorSddlForm($section)\n  [System.IO.File]::WriteAllText($Snapshot, $sddl, [System.Text.Encoding]::UTF8)\n} elseif ($Mode -eq 'deny') {\n  if (-not $Sid) { throw 'SID required for deny' }\n  $acl = Get-Acl -LiteralPath $FilePath\n  if (-not $acl.AreAccessRulesProtected) { throw 'DACL is not protected before deny' }\n  $identity = [System.Security.Principal.SecurityIdentifier]::new($Sid)\n  $rights = [System.Security.AccessControl.FileSystemRights]::WriteData -bor [System.Security.AccessControl.FileSystemRights]::AppendData\n  $deny = [System.Security.AccessControl.FileSystemAccessRule]::new($identity, $rights, [System.Security.AccessControl.AccessControlType]::Deny)\n  $acl.AddAccessRule($deny)\n  Set-Acl -LiteralPath $FilePath -AclObject $acl\n} elseif ($Mode -eq 'restore') {\n  $sddl = [System.IO.File]::ReadAllText($Snapshot, [System.Text.Encoding]::UTF8)\n  $acl = Get-Acl -LiteralPath $FilePath\n  $acl.SetSecurityDescriptorSddlForm($sddl, $section)\n  Set-Acl -LiteralPath $FilePath -AclObject $acl\n} else {\n  $expected = [System.IO.File]::ReadAllText($Snapshot, [System.Text.Encoding]::UTF8)\n  $acl = Get-Acl -LiteralPath $FilePath\n  if (-not $acl.AreAccessRulesProtected) { throw 'DACL protection lost after restore' }\n  if (@($acl.Access | Where-Object { $_.IsInherited }).Count -ne 0) { throw 'DACL inherited ACE after restore' }\n  $actual = $acl.GetSecurityDescriptorSddlForm($section)\n  if ($actual -cne $expected) { throw \"DACL mismatch: expected $expected; actual $actual\" }\n}\n";
export function withDeniedJournal(file: string, action: () => void): void {
  const scratch = join(file + '.control');
  const script = join(file + '.acl.ps1');
  const snapshots = [join(file + '.journal.sddl'), join(file + '.control.sddl')];
  const targets = [file, scratch];
  writeFileSync(scratch, 'control');
  let restore = () => {};
  let primary: unknown;
  const failures: unknown[] = [];
  try {
    if (process.platform === 'win32') {
      writeFileSync(script, windowsAcl);
      const who = spawnSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
      assert.equal(who.status, 0, who.stderr);
      const sid = who.stdout.match(/S-1-(?:\d+-)+\d+/)?.[0];
      assert.ok(sid, 'Windows SID is required');
      const acl = (mode: string, target: string, snap: string) => {
        const result = spawnSync(
          'pwsh',
          [
            '-NoProfile',
            '-NonInteractive',
            '-File',
            script,
            '-Mode',
            mode,
            '-FilePath',
            target,
            '-Snapshot',
            snap,
            '-Sid',
            sid,
          ],
          { encoding: 'utf8', timeout: 30000 },
        );
        assert.equal(result.status, 0, result.stdout + result.stderr);
      };
      for (let i = 0; i < targets.length; i++) acl('protect', targets[i]!, snapshots[i]!);
      for (let i = 0; i < targets.length; i++) {
        acl('save', targets[i]!, snapshots[i]!);
        acl('verify', targets[i]!, snapshots[i]!);
      }
      restore = () => {
        const errors: unknown[] = [];
        for (let i = 0; i < targets.length; i++) {
          try {
            acl('restore', targets[i]!, snapshots[i]!);
            acl('verify', targets[i]!, snapshots[i]!);
          } catch (e) {
            errors.push(e);
          }
        }
        if (errors.length) throw new AggregateError(errors, 'DACL restore failed');
      };
      for (let i = 0; i < targets.length; i++) {
        readFileSync(targets[i]!);
        closeSync(openSync(targets[i]!, 'a'));
        acl('deny', targets[i]!, snapshots[i]!);
      }
    } else {
      assert.equal(typeof process.getuid, 'function', 'POSIX uid must be available');
      assert.notEqual(process.getuid!(), 0, 'non-root POSIX user required');
      const modes = targets.map(path => statSync(path).mode & 0o7777);
      restore = () => {
        targets.forEach((path, i) => {
          chmodSync(path, modes[i]!);
          assert.equal(statSync(path).mode & 0o7777, modes[i]);
        });
      };
      targets.forEach(path => {
        readFileSync(path);
        closeSync(openSync(path, 'a'));
        chmodSync(path, 0o444);
      });
    }
    for (const path of targets) {
      readFileSync(path);
      assert.throws(() => openSync(path, 'a'), /EACCES|EPERM|permission|denied/i);
    }
    action();
    restore();
    restore = () => {};
    for (const path of targets) closeSync(openSync(path, 'a'));
  } catch (error) {
    primary = error;
  } finally {
    try {
      restore();
    } catch (error) {
      failures.push(error);
    }
    for (const path of [scratch, script, ...snapshots]) {
      try {
        rmSync(path, { force: true });
      } catch (error) {
        failures.push(error);
      }
    }
  }
  if (primary || failures.length)
    throw new AggregateError([...(primary ? [primary] : []), ...failures], 'permission fixture failed');
}
