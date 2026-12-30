// Shared by both browser starters. The editor can preview themes without sharing its own preference.
export const themeToggle = `import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'system' | 'dark' | 'light';
const media = window.matchMedia('(prefers-color-scheme: dark)');
function initial(): Theme {
  try {
    const value = localStorage.getItem('site-theme');
    if (value === 'dark' || value === 'light' || value === 'system') return value;
  } catch { /* Storage may be blocked in embedded previews. */ }
  return 'system';
}

function save(value: Theme) {
  try { localStorage.setItem('site-theme', value); } catch { /* Session only */ }
}

export default function ThemeToggle({ fixed }: { fixed?: 'dark' | 'light' }) {
  const [mode, setMode] = useState<Theme>(initial);
  const [night, setNight] = useState(media.matches);
  const active = fixed ?? mode;
  const dark = active === 'system' ? night : active === 'dark';
  useEffect(() => {
    const update = () => setNight(media.matches);
    const receive = (event: MessageEvent) => {
      if (event.source !== parent || parent === window) return;
      const value = event.data?.theme;
      if (!fixed && event.data?.type === 'liftoff-theme' &&
          ['light', 'dark', 'system'].includes(value)) {
        save(value);
        setMode(value);
        parent.postMessage({ type: 'liftoff-mode', theme: value }, '*');
      }
    };
    media.addEventListener('change', update);
    window.addEventListener('message', receive);
    if (parent !== window) parent.postMessage({ type: 'liftoff-ready', fixed }, '*');
    return () => {
      media.removeEventListener('change', update);
      window.removeEventListener('message', receive);
    };
  }, [fixed]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }, [dark]);
  if (fixed) return null;
  return <button type="button" aria-label={dark ? 'Use light mode' : 'Use dark mode'}
    className="fixed bottom-5 right-5 z-50 rounded-full border border-slate-200 bg-white p-3 text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    onClick={() => {
      const next = dark ? 'light' : 'dark';
      setMode(next);
      save(next);
      if (parent !== window) parent.postMessage({ type: 'liftoff-mode', theme: next }, '*');
    }}>
    {dark ? <Sun size={18} /> : <Moon size={18} />}
  </button>;
}
`;
