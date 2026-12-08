/** Decode Git's NUL-delimited paths without silently replacing invalid UTF-8 bytes. */
export function decodeGitPaths(bytes: Buffer): string[] {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).split('\0').filter(Boolean);
}
