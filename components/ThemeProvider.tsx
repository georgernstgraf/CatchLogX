"use client";

import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
import { resolveTheme, type Theme } from "@/lib/theme";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// The theme lives outside React (localStorage + system preference) and is read
// with useSyncExternalStore instead of being copied into state in an effect
// (react-hooks/set-state-in-effect, #173).
const STORAGE_KEY = "theme";
const listeners = new Set<() => void>();

function darkSchemeQuery() {
  return window.matchMedia("(prefers-color-scheme: dark)");
}

function subscribe(onChange: () => void) {
  const query = darkSchemeQuery();
  listeners.add(onChange);
  window.addEventListener("storage", onChange); // choice made in another tab
  query.addEventListener("change", onChange); // system preference changed
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
    query.removeEventListener("change", onChange);
  };
}

function getSnapshot(): Theme {
  return resolveTheme(
    localStorage.getItem(STORAGE_KEY),
    darkSchemeQuery().matches,
  );
}

// Server render and hydration start light, as before.
function getServerSnapshot(): Theme {
  return "light";
}

function storeTheme(theme: Theme) {
  localStorage.setItem(STORAGE_KEY, theme);
  listeners.forEach((notify) => notify());
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toggleTheme = () => {
    storeTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
