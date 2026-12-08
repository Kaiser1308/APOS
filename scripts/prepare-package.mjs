import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BUILD_INFO, finishBuild } from './finish-build.mjs';

const root = resolve(import.meta.dirname, '..');
const temporary = mkdtempSync(join(tmpdir(), 'apos-build-'));
const output = join(temporary, 'dist');
const destination = join(root, 'dist');

function matches(left, right) {
  const a = lstatSync(left);
  const b = lstatSync(right);
  if (a.isSymbolicLink() || b.isSymbolicLink()) return false;
  if (a.isFile() && b.isFile()) return readFileSync(left).equals(readFileSync(right));
  if (!a.isDirectory() || !b.isDirectory()) return false;
  // The build identity is not tsc output: it is written again below, for the commit being packed.
  const names = readdirSync(left).sort();
  const other = readdirSync(right)
    .filter(name => right !== destination || name !== BUILD_INFO)
    .sort();
  return (
    names.length === other.length &&
    names.every((name, index) => name === other[index] && matches(join(left, name), join(right, name)))
  );
}

try {
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--outDir', output], {
    cwd: root,
    stdio: 'inherit',
  });
  if (existsSync(destination)) {
    if (!matches(output, destination))
      throw new Error('dist differs from a clean build; inspect and remove it before packing');
  } else {
    mkdirSync(destination);
    for (const name of readdirSync(output))
      cpSync(join(output, name), join(destination, name), { recursive: true, errorOnExist: true, force: false });
  }
  finishBuild(destination);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
