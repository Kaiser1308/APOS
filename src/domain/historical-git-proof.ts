import { z } from 'zod';

const sha = z.string().regex(/^[a-f0-9]{40,64}$/);
export const historicalGitProofSchema = z.object({
  candidate: sha,
  locks: z.array(sha),
  paths: z.array(z.string()),
  setups: z.array(sha),
  originBlobs: z.array(z.string()),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
export type HistoricalGitProof = z.infer<typeof historicalGitProofSchema>;
