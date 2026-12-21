// Theme management — dark / light / system
export type Theme = 'light' | 'dark' | 'system';

const KEY = 'lumina-theme';

export function getStoredTheme(): Theme {
  return (localStorage.getItem(KEY) as Theme) ?? 'system';
}

export function setStoredTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  applyTheme(theme);
}

export function applyTheme(theme: Theme) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
}

/** Call once on app startup */
export function initTheme() {
  const theme = getStoredTheme();
  applyTheme(theme);

  // Re-apply when system preference changes
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getStoredTheme() === 'system') applyTheme('system');
  });
}
