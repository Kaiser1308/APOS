/** Legacy compatibility for the old parser export; terminal text is no longer interpreted. */
export const SCREENS = {
  codex: {
    unsentBrief: (lines: string[]): boolean => {
      void lines;
      return false;
    },
  },
};
