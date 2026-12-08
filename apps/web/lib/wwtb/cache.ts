'use client';
/**
 * What each WWTB screen showed last, kept in memory for this tab. Coming back to a screen shows
 * that at once and refreshes it in the background, instead of "Loading…" on every tab switch.
 * Keyed by account, so a different sign-in never sees someone else's data; gone on reload or sign-out
 * (sign-out reloads the page).
 */
import { useCallback, useState } from 'react';

const mem = new Map<string, unknown>();

export function cachedValue<T>(key: string): T | undefined {
  return mem.get(key) as T | undefined;
}

export function rememberValue<T>(key: string, value: T) {
  mem.set(key, value);
}

export function clearWwtbCache() {
  mem.clear();
}

/** useState that starts from the last value under `key` and remembers every new one. */
export function useCachedState<T>(key: string, empty: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => (mem.has(key) ? (mem.get(key) as T) : empty));
  const set = useCallback((v: T) => {
    mem.set(key, v);
    setValue(v);
  }, [key]);
  return [value, set];
}
