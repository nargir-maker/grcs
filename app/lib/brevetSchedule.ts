// app/lib/brevetSchedule.ts
// Shared helpers for the /brevets list views (cards, compact weekly list,
// month calendar). Rules mirror the Flutter app's brevet_list_screen.dart and
// brevet_model.dart so both show the same live / completed / colour states.

export interface ScheduleBrevet {
  id: string;
  title: string;
  distance: number;
  date: string;          // ISO string ('' when unknown)
  start: string;
  type: string;
  closeTimeIso?: string; // organizer-set official close (extra.closeTimeIso)
}

// ── Distance buckets (nominalDistanceBands in the app) ────────────────
const BANDS: Record<number, [number, number]> = {
  200:  [189, 225],
  300:  [289, 325],
  400:  [389, 425],
  600:  [589, 625],
  1000: [989, 1025],
};

export function distanceBucket(d: number): string {
  if (d < BANDS[200][0])  return '<200';
  if (d > BANDS[1000][1]) return '1000+';
  for (const cat of [1000, 600, 400, 300]) {
    if (d >= BANDS[cat][0]) return String(cat);
  }
  return '200';
}

export const isHbs = (type: string) => type.trim().toUpperCase() === 'HBS';

/** Compact-row / calendar chip colour. Text on it is always BADGE_TEXT. */
export function badgeColor(b: ScheduleBrevet): string {
  if (isHbs(b.type)) return '#C5D67E';
  switch (distanceBucket(b.distance)) {
    case '<200': return '#B0BEC5';
    case '200':  return '#4FC3F7';
    case '300':  return '#4DD0B4';
    case '400':  return '#FFB74D';
    case '600':  return '#F48A87';
    default:     return '#CE93D8'; // 1000 / 1000+
  }
}
export const BADGE_TEXT = '#001429';

// ── Dates ─────────────────────────────────────────────────────────────
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function mondayOf(d: Date): Date {
  const day = startOfDay(d);
  const offset = (day.getDay() + 6) % 7; // Mon=0 … Sun=6
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - offset);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

/** 'YYYY-MM-DD' in local time — stable key for a day. */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000);
}

// ── Status (BrevetModel.closeDateTime / _isLiveNow / _getStatus) ──────
function limitMinutes(distance: number): number {
  if (distance >= 1000) return 75 * 60;
  if (distance >= 600)  return 40 * 60;
  if (distance >= 400)  return 27 * 60;
  if (distance === 360) return 24 * 60;
  if (distance >= 300)  return 20 * 60;
  return 13 * 60 + 30;
}

export function closeDate(b: ScheduleBrevet): Date | null {
  if (b.closeTimeIso) {
    const o = new Date(b.closeTimeIso);
    if (!isNaN(o.getTime())) return o;
  }
  if (!b.date) return null;
  const start = new Date(b.date);
  if (isNaN(start.getTime())) return null;
  return new Date(start.getTime() + limitMinutes(b.distance) * 60000);
}

/** Starts today, or started earlier and hasn't closed yet. */
export function isLiveNow(b: ScheduleBrevet, now = new Date()): boolean {
  if (!b.date) return false;
  const day = startOfDay(new Date(b.date));
  const today = startOfDay(now);
  if (day.getTime() === today.getTime()) return true;
  const close = closeDate(b);
  return day < today && !!close && now < close;
}

export function isCompleted(b: ScheduleBrevet, now = new Date()): boolean {
  const close = closeDate(b);
  return !!close && now > close;
}

/** «Έως · N ημ.»: running now, or starting within the next N days. */
export function inNextDays(b: ScheduleBrevet, days: number, now = new Date()): boolean {
  if (!b.date) return false;
  if (isLiveNow(b, now)) return true;
  const diff = daysBetween(now, new Date(b.date));
  return diff > 0 && diff <= days;
}

// ── Formatting ────────────────────────────────────────────────────────
const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

/** "ΣΑΒ" / "SAT" — upper case, no accents or dots. */
export function weekdayShort(d: Date, locale: string): string {
  return stripAccents(d.toLocaleDateString(locale, { weekday: 'short' })).toUpperCase().replace(/\./g, '');
}

/** Month as it reads after a day number ("Μαΐ", "May"). */
export function monthShort(d: Date, locale: string): string {
  const part = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })
    .formatToParts(d).find((p) => p.type === 'month');
  return (part?.value ?? '').replace(/\./g, '');
}

/** "ΣΑΒ 8 – ΚΥΡ 9 Μαΐ", "ΣΑΒ 8 Μαΐ", "ΣΑΒ 31 Μαΐ – ΚΥΡ 1 Ιουν". */
export function weekSpan(first: Date, last: Date, locale: string): string {
  const w = (d: Date) => `${weekdayShort(d, locale)} ${d.getDate()}`;
  if (sameDay(first, last)) return `${w(first)} ${monthShort(first, locale)}`;
  if (first.getMonth() === last.getMonth()) return `${w(first)} – ${w(last)} ${monthShort(last, locale)}`;
  return `${w(first)} ${monthShort(first, locale)} – ${w(last)} ${monthShort(last, locale)}`;
}

export function timeHHmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
