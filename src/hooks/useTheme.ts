import { useCallback, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'theme';

const readChoice = (): ThemeChoice => {
  const saved = localStorage.getItem(KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
};

/**
 * System / Light / Dark (decisions/007-light-and-dark-themes.md).
 * "System" removes data-theme so brand.css follows prefers-color-scheme.
 * index.html applies a saved choice before first paint, so there is no flash.
 */
export const useTheme = () => {
  const [theme, setThemeState] = useState<ThemeChoice>(readChoice);

  const setTheme = useCallback((next: ThemeChoice) => {
    if (next === 'system') {
      localStorage.removeItem(KEY);
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem(KEY, next);
      document.documentElement.dataset.theme = next;
    }
    setThemeState(next);
  }, []);

  return { theme, setTheme };
};
