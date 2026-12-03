// Light or dark mode: stored on this device, applied as data-theme on <html> (see styles.css)
import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'hsj:theme';
const EVT = 'hsj-theme';

export function getTheme(): Theme {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

export function applyTheme(t: Theme = getTheme()) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#121110' : '#f4f2f0');
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* private mode: this visit only */ }
  applyTheme(t);
  window.dispatchEvent(new Event(EVT));
}

export function useTheme(): Theme {
  const [t, set] = useState(getTheme);
  useEffect(() => {
    const on = () => set(getTheme());
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  return t;
}
