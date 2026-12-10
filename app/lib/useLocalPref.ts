'use client';

// app/lib/useLocalPref.ts
// A small preference remembered in localStorage (like the app's
// SharedPreferences). Uses useSyncExternalStore, so the server render and the
// first client render both see the fallback and there is no hydration mismatch.

import { useCallback, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', cb);
  };
}

export function useLocalPref<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
): [T, (v: T) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        const v = window.localStorage.getItem(key) as T | null;
        return v !== null && allowed.includes(v) ? v : fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );

  const set = useCallback((v: T) => {
    try { window.localStorage.setItem(key, v); } catch { /* private mode */ }
    listeners.forEach((l) => l());
  }, [key]);

  return [value, set];
}
