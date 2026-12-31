import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { STORAGE_KEYS } from '../config/appConfig';
import { getStoredValue, setStoredValue } from '../services/preferencesStorage';
import { syncNativeStatusBar } from '../services/nativeBridge';

const ThemeContext = createContext({
  theme: 'light',
  isDark: false,
  toggleTheme: () => {},
  setTheme: () => {},
});

function applyThemeToDocument(mode) {
  const root = document.documentElement;
  const dark = mode === 'dark';
  root.classList.toggle('dark', dark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', dark ? '#020617' : '#059669');
  }
  void syncNativeStatusBar(dark);
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  useEffect(() => {
    let active = true;
    getStoredValue(STORAGE_KEYS.THEME).then((saved) => {
      if (!active) return;
      if (saved === 'dark' || saved === 'light') {
        setThemeState(saved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback((nextTheme) => {
    const normalized = nextTheme === 'dark' ? 'dark' : 'light';
    setThemeState(normalized);
    setStoredValue(STORAGE_KEYS.THEME, normalized);
  }, []);

  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setThemeState(next);
    setStoredValue(STORAGE_KEYS.THEME, next);
  }, [theme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        toggleTheme,
        setTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
