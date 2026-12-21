// Holiday look, on by itself from 20 Dec to 7 Jan (until Θεοφάνεια), nothing
// to remove afterwards. Christmas until 31 Dec, then New Year (ρόδι γούρι).
// Preview any day with ?festive=xmas | newyear | off (kept for the tab).

import { useSyncExternalStore } from 'react';

export type FestivePhase = 'xmas' | 'newyear';

export function festivePhase(now: Date = new Date()): FestivePhase | null {
  const m = now.getMonth(), d = now.getDate();
  if (m === 11 && d >= 20) return 'xmas';
  if (m === 0 && d <= 7) return 'newyear';
  return null;
}

// The year «σε αριθμούς» looks back on: in January it is still last year.
export function reviewYear(now: Date = new Date()): number {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

const PREVIEW_KEY = 'grc_festive_preview';

function readPhase(): FestivePhase | null {
  try {
    const q = new URLSearchParams(window.location.search).get('festive');
    if (q) sessionStorage.setItem(PREVIEW_KEY, q);
    const o = q ?? sessionStorage.getItem(PREVIEW_KEY);
    if (o === 'off') return null;
    if (o === 'xmas' || o === 'newyear') return o;
  } catch { /* private browsing */ }
  return festivePhase();
}

const subscribe = () => () => {};

// null on the server and in the first client render (the pages are static),
// the real phase right after.
export function useFestive(): FestivePhase | null {
  return useSyncExternalStore(subscribe, readPhase, () => null);
}

// Snow on/off, chosen with the ❄ button (SiteSnow) and kept on this device.
const SNOW_KEY = 'grc_snow';
const SNOW_EVENT = 'grc-snow';

function subscribeSnow(cb: () => void) {
  window.addEventListener(SNOW_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(SNOW_EVENT, cb); window.removeEventListener('storage', cb); };
}

function readSnow(): boolean {
  try { return localStorage.getItem(SNOW_KEY) !== 'off'; } catch { return true; }
}

export function useSnowOn(): boolean {
  return useSyncExternalStore(subscribeSnow, readSnow, () => true);
}

export function setSnowOn(on: boolean) {
  try { if (on) localStorage.removeItem(SNOW_KEY); else localStorage.setItem(SNOW_KEY, 'off'); } catch { /* private browsing */ }
  window.dispatchEvent(new Event(SNOW_EVENT));
}
