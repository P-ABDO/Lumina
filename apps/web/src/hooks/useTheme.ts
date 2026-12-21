import { useState, useCallback } from 'react';
import { type Theme, getStoredTheme, setStoredTheme } from '../lib/theme';

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(getStoredTheme);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    setStoredTheme(t);
  }, []);

  const toggle = useCallback(() => {
    // cycle: light → dark → system → light
    const next: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' };
    setTheme(next[getStoredTheme()]);
  }, [setTheme]);

  return { theme, setTheme, toggle };
}
