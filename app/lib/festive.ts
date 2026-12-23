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

// The year the fireworks greet: from 31 Dec it is already the next one.
export function welcomedYear(now: Date = new Date()): number {
  return now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
}

// Which effect falls over the pages: snow, fireworks or nothing, chosen with
// the button in SiteSnow and kept on this device. Left alone it follows the
// season, as in the app: snow until 30 Dec, fireworks from New Year's Eve.
// A choice of snow or fireworks lasts for the phase it was made in (someone
// who kept snow at Christmas still gets the fireworks at New Year); «nothing»
// lasts until changed.
export type FestiveFx = 'snow' | 'fireworks' | 'off';

const FX_KEY = 'grc_fx';
const OLD_SNOW_KEY = 'grc_snow';  // the old on/off switch: 'off' or absent
const FX_EVENT = 'grc-fx';

export function defaultFx(phase: FestivePhase, now: Date = new Date()): FestiveFx {
  if (phase === 'newyear') return 'fireworks';
  return now.getMonth() === 11 && now.getDate() === 31 ? 'fireworks' : 'snow';
}

function subscribeFx(cb: () => void) {
  window.addEventListener(FX_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(FX_EVENT, cb); window.removeEventListener('storage', cb); };
}

function readFx(): FestiveFx | null {
  try {
    const v = localStorage.getItem(FX_KEY);
    if (v === 'off') return 'off';
    const [phase, fx] = (v ?? '').split(':');
    if ((fx === 'snow' || fx === 'fireworks') && phase === readPhase()) return fx;
    if (localStorage.getItem(OLD_SNOW_KEY) === 'off') return 'off';
  } catch { /* private browsing */ }
  return null;
}

// The effect to show now, or null outside the season.
export function useFestiveFx(): FestiveFx | null {
  const phase = useFestive();
  const chosen = useSyncExternalStore(subscribeFx, readFx, () => null);
  if (!phase) return null;
  return chosen ?? defaultFx(phase);
}

export function setFestiveFx(fx: FestiveFx) {
  try {
    localStorage.removeItem(OLD_SNOW_KEY);
    localStorage.setItem(FX_KEY, fx === 'off' ? 'off' : `${readPhase()}:${fx}`);
  } catch { /* private browsing */ }
  window.dispatchEvent(new Event(FX_EVENT));
}
