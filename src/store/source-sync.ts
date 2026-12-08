import { closeSync, fsyncSync, openSync } from 'node:fs';
import { join } from 'node:path';

/** Make a Goal source snapshot durable before its event; Windows cannot fsync directory handles through Node. */
export function syncSourceSnapshot(home: string, path: string, goalId: string): void {
  const sync = (target: string, mode: 'r' | 'r+') => {
    const fd = openSync(target, mode);
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  sync(path, 'r+');
  if (process.platform !== 'win32') {
    sync(join(home, 'sources', goalId), 'r');
    sync(join(home, 'sources'), 'r');
    sync(home, 'r');
  }
}
