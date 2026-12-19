// Theme choice: follow Windows (default), or force light/dark. Stored locally like the media preferences.
export type Theme = 'system' | 'light' | 'dark';
const key = 'iamaster.theme';
export function savedTheme(): Theme {
  const value = localStorage.getItem(key);
  return value === 'light' || value === 'dark' ? value : 'system';
}
export function applyTheme(theme: Theme = savedTheme()): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  if (theme === 'system') localStorage.removeItem(key);
  else localStorage.setItem(key, theme);
}
