import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';

/** Opt-in covers dependencies hidden inside a tool. Only simple, checkout-relative
 * shell invocations have a known input descriptor. Leave shell expressions separate.
 */
export function fixedCommandInputs(command: string, root: string): boolean {
  const plain = command.replaceAll('{report}', 'report');
  const word = /(?:^| +)(?:"([\w./=*? -]+)"|'([\w./=*? -]+)'|([\w./=*?-]+))(?= |$)/gy;
  let end = 0;
  for (const match of plain.trim().matchAll(word)) {
    const argument = match[1] ?? match[2] ?? match[3]!;
    for (const value of argument.split('=')) {
      const path = posix.normalize(posix.join(root, value));
      if (posix.isAbsolute(value) || path === '..' || path.startsWith('../')) return false;
    }
    end = match.index + match[0].length;
  }
  return end > 0 && end === plain.trim().length;
}

/** A committed link may resolve to mutable data outside the checkout; a gitlink has
 * a separate working tree. Neither is attested by the enclosing commit alone.
 */
export function fixedCheckoutInputs(workspace: string): boolean {
  try {
    const entries = execFileSync('git', ['ls-files', '--stage', '-z'], {
      cwd: workspace,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 16 * 1024 * 1024,
    });
    return !/(?:^|\0)(?:120000|160000) /.test(entries);
  } catch {
    return false;
  }
}
