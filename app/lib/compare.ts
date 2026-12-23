// Member-vs-member comparison: the same 15 rounds and winner rules as the app
// (lib/screens/compare_members_screen.dart). Pure functions, no Firestore.

import type { MemberProfile, BrevetEvent } from '@/app/lib/memberProfile';

export type RoundKind = 'num' | 'date' | 'rank';

export interface CompareRound {
  key: string;        // message key (compare.round_<key>) or a fixed label
  label?: string;     // fixed label (club names, PBP…) — not translated
  icon: string;
  kind: RoundKind;
  me: number | null;  // num: value · date: year*12+month · rank: position (0 = unranked)
  other: number | null;
  suffix?: string;    // ' km', ' m', ' h'
  rankTotal?: number;
}

// 1 = me scores, -1 = other scores, 0 = nobody (tie / no data).
export function roundWinner(r: CompareRound, earlierWins = false): number {
  const a = r.me, b = r.other;
  if (r.kind === 'rank') {
    const x = a ?? 0, y = b ?? 0;
    if (x === y) return 0;
    if (x <= 0) return -1;
    if (y <= 0) return 1;
    return x < y ? 1 : -1;
  }
  if (r.kind === 'date') {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (a === b) return 0;
    return (a < b) === earlierWins ? 1 : -1;
  }
  const x = a ?? 0, y = b ?? 0;
  return x > y ? 1 : y > x ? -1 : 0;
}

export function winnerOf(r: CompareRound): number {
  return roundWinner(r, r.key === 'firstBrevet');
}

const allEvents = (m: MemberProfile): BrevetEvent[] =>
  Object.values(m.history).flatMap(y => y.events);

const isHbs = (t: string) => (t ?? '').trim().toUpperCase() === 'HBS';

// SR per club: a 200 + 300 + 400 + 600 (exact distances) in one calendar year,
// counting only events homologated by that club, never HBS.
export function srCountFor(m: MemberProfile, club: 'acp' | 'har'): number {
  let n = 0;
  for (const y of Object.values(m.history)) {
    const seen = new Set<string>();
    for (const e of y.events) {
      if (!(e[club] ?? '').toString().trim()) continue;
      if (isHbs(e.t)) continue;
      seen.add((e.rawD ?? String(e.d)).trim());
    }
    if (['200', '300', '400', '600'].every(d => seen.has(d))) n++;
  }
  return n;
}

// Fond de Culotte: real ride time (rt, h:mm) when recorded, else d / 15 km/h.
export function saddleHours(m: MemberProfile): number {
  let h = 0;
  for (const e of allEvents(m)) {
    const rt = e.rt?.trim() ?? '';
    if (rt.includes(':')) {
      const [hh, mm] = rt.split(':');
      h += (parseFloat(hh) || 0) + (parseFloat(mm) || 0) / 60;
    } else if (e.d > 0) {
      h += e.d / 15;
    }
  }
  return Math.round(h);
}

const GREEK_MONTHS: [string, number][] = [
  ['Ιαν', 1], ['Φεβ', 2], ['Μαρ', 3], ['Απρ', 4],
  ['Μαΐ', 5], ['Μαϊ', 5], ['Μάϊ', 5], ['Μάι', 5], ['Μαι', 5],
  ['Ιουν', 6], ['Ιουλ', 7], ['Αυγ', 8], ['Σεπ', 9], ['Οκτ', 10], ['Νοε', 11], ['Δεκ', 12],
];

// Month index (year*12 + month-1) of an event date: Greek ("Σαβ 29 Αυγ 2026")
// or ISO for self-recorded rides. null when it can't be read.
export function eventMonth(dt: string): number | null {
  const s = (dt ?? '').trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return parseInt(iso[1]) * 12 + parseInt(iso[2]) - 1;
  const ym = s.match(/\d{4}/);
  if (!ym) return null;
  const year = parseInt(ym[0]);
  if (year <= 1900) return null;
  const month = GREEK_MONTHS.find(([k]) => s.includes(k))?.[1];
  if (!month) return null;
  return year * 12 + month - 1;
}

function brevetMonths(m: MemberProfile): { first: number | null; last: number | null } {
  let first: number | null = null, last: number | null = null;
  for (const e of allEvents(m)) {
    const v = eventMonth(e.dt);
    if (v == null) continue;
    if (first == null || v < first) first = v;
    if (last == null || v > last) last = v;
  }
  return { first, last };
}

// ── Πάνθεον ranks (slim /api/pantheon-ranks: [lepoteId, harId] in rank order)
export type RankIds = [string, string][];
export interface PantheonRanks { km: RankIds; ascent: RankIds; brevets: RankIds; fdc: RankIds }

function rankOf(arr: RankIds | undefined, m: MemberProfile): number {
  if (!arr) return 0;
  const lep = m.lepoteId && m.lepoteId !== '0' ? m.lepoteId : '';
  const har = m.harId && m.harId !== '0' ? m.harId : '';
  if (!lep && !har) return 0;
  const i = arr.findIndex(([l, h]) => (!!lep && l === lep) || (!!har && h === har));
  return i + 1; // 0 when absent
}

export function monthLabel(v: number | null, locale: string): string {
  if (v == null) return '—';
  const el = ['ΙΑΝ', 'ΦΕΒ', 'ΜΑΡ', 'ΑΠΡ', 'ΜΑΪ', 'ΙΟΥΝ', 'ΙΟΥΛ', 'ΑΥΓ', 'ΣΕΠ', 'ΟΚΤ', 'ΝΟΕ', 'ΔΕΚ'];
  const en = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${(locale === 'en' ? en : el)[v % 12]} ${Math.floor(v / 12)}`;
}

export function buildRounds(me: MemberProfile, other: MemberProfile, ranks: PantheonRanks | null): CompareRound[] {
  const ascent = (m: MemberProfile) => allEvents(m).reduce((s, e) => s + (e.as || 0), 0);
  const pbp = (m: MemberProfile) => allEvents(m).filter(e => (e.t ?? '').toUpperCase() === 'PBP').length;
  const md = brevetMonths(me), od = brevetMonths(other);
  const rank = (key: keyof PantheonRanks, icon: string): CompareRound => ({
    key: `rank_${key}`, icon, kind: 'rank',
    me: rankOf(ranks?.[key], me), other: rankOf(ranks?.[key], other),
    rankTotal: ranks?.[key]?.length ?? 0,
  });
  return [
    { key: 'totalKm', icon: '🛣️', kind: 'num', me: me.totalKm, other: other.totalKm, suffix: ' km' },
    { key: 'brevets', label: 'Brevets', icon: '🏁', kind: 'num', me: me.totalBrevets, other: other.totalBrevets },
    { key: 'ascent', icon: '⛰️', kind: 'num', me: ascent(me), other: ascent(other), suffix: ' m' },
    { key: 'fdc', label: 'Fond de Culotte', icon: '⏱️', kind: 'num', me: saddleHours(me), other: saddleHours(other), suffix: ' h' },
    { key: 'srAcp', label: 'SR ΛΕ.ΠΟ.Τ.Ε.', icon: '🎖️', kind: 'num', me: srCountFor(me, 'acp'), other: srCountFor(other, 'acp') },
    { key: 'srHar', label: 'SR HAR', icon: '🎖️', kind: 'num', me: srCountFor(me, 'har'), other: srCountFor(other, 'har') },
    { key: 'sre', label: 'SRe (600km·10.000m+)', icon: '🏔️', kind: 'num', me: me.sreCount, other: other.sreCount },
    { key: 'pbp', label: 'PBP', icon: '🏆', kind: 'num', me: pbp(me), other: pbp(other) },
    { key: 'longest', icon: '📏', kind: 'num', me: me.maxDist, other: other.maxDist, suffix: ' km' },
    { key: 'firstBrevet', icon: '🕰️', kind: 'date', me: md.first, other: od.first },
    { key: 'latestBrevet', icon: '📅', kind: 'date', me: md.last, other: od.last },
    rank('km', '📊'),
    rank('ascent', '📊'),
    rank('brevets', '📊'),
    rank('fdc', '📊'),
  ];
}
