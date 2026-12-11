'use client';

// app/components/SrPlanStrip.tsx
// «Πλάνο SR» strip under the month calendar — port of _srPlanStrip in the
// app's brevet_list_screen.dart. One slot per SR distance (200 · 300 · 400 ·
// 600): ✓ + date when the rider already finished one this season (history),
// else ★ + date of the brevet they starred for it, else «—». Built from the
// whole season, not the filtered list. HBS and Flèche don't count. An SR is
// per club (all 4 ΛΕ.ΠΟ.Τ.Ε./ACP or all 4 HAR), so a plan that can't be one
// club is flagged «⚠ μικτό».

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { distanceBucket, isHbs, startOfDay } from '@/app/lib/brevetSchedule';
import type { HistoryEvent } from '@/app/lib/useMyHistory';

type Club = 'ACP' | 'HAR';
const BOTH: readonly Club[] = ['ACP', 'HAR'];
const SR_DISTANCES = [200, 300, 400, 600] as const;
type SrDist = (typeof SR_DISTANCES)[number];
// Same colours as the calendar's distance chips (badgeColor).
const COLOR: Record<SrDist, string> = { 200: '#4FC3F7', 300: '#4DD0B4', 400: '#FFB74D', 600: '#F48A87' };

export interface SrBrevet {
  id: string;
  title: string;
  distance: number;
  date: string;                    // ISO
  type: string;
  club: 'ACP' | 'HAR' | 'BOTH';    // certCategory: co-organised = BOTH
}

const isFleche = (...s: string[]) => s.some((x) => x.toUpperCase().includes('FLECHE'));

function srDist(km: number): SrDist | null {
  const d = Number(distanceBucket(km));
  return (SR_DISTANCES as readonly number[]).includes(d) ? (d as SrDist) : null;
}

// History event → clubs it validates for; no homologation yet (results not
// in, e.g. a self-recorded ride) → could be either.
function eventClubs(e: HistoryEvent): readonly Club[] {
  const c: Club[] = [];
  if (e.acp) c.push('ACP');
  if (e.har) c.push('HAR');
  return c.length ? c : BOTH;
}

// Greek-abbreviated history dates ("12 Μαΐ 2026"), as UIHelpers.parseGreekDate.
function parseGreekDate(dt: string): Date | null {
  const mm: Record<string, number> = {
    'ιαν': 1, 'φεβ': 2, 'μαρ': 3, 'απρ': 4, 'μαΐ': 5, 'μαϊ': 5, 'μαι': 5, 'μάι': 5, 'μάϊ': 5,
    'ιουν': 6, 'ιουλ': 7, 'αυγ': 8, 'σεπ': 9, 'οκτ': 10, 'νοε': 11, 'δεκ': 12,
  };
  let s = dt.toLowerCase().trim();
  for (const [k, v] of Object.entries(mm)) s = s.replaceAll(k, ` ${v} `);
  const p = s.replace(/[^0-9]/g, ' ').trim().split(/\s+/).filter(Boolean).map(Number);
  if (p.length < 3) return null;
  const y = p[2] < 100 ? p[2] + 2000 : p[2];
  const d = new Date(y, p[1] - 1, p[0]);
  return isNaN(d.getTime()) ? null : d;
}

const dM = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;

export default function SrPlanStrip({ season, events, isStarred, onJump }: {
  season: SrBrevet[];              // the shown year's brevets, unfiltered
  events: HistoryEvent[];          // the rider's history for that year
  isStarred: (id: string) => boolean;
  onJump: (date: Date) => void;    // show that date's month and week
}) {
  const t = useTranslations('brevets');
  const [hint, setHint] = useState(false);
  const today = startOfDay(new Date());

  const starred = new Map<SrDist, SrBrevet[]>();
  for (const b of season) {
    if (!b.date || isHbs(b.type) || isFleche(b.type, b.title) || !isStarred(b.id)) continue;
    const d = srDist(b.distance);
    if (d) starred.set(d, [...(starred.get(d) ?? []), b]);
  }

  const done = new Map<SrDist, { date: Date; clubs: readonly Club[] }[]>();
  for (const e of events) {
    if (isHbs(e.t) || isFleche(e.t, e.n)) continue;
    const rt = e.rt.toUpperCase();
    if (rt === 'DNF' || rt === 'DNS') continue;
    const d = srDist(e.d);
    const date = parseGreekDate(e.dt);
    if (d && date) done.set(d, [...(done.get(d) ?? []), { date, clubs: eventClubs(e) }]);
  }

  // Clubs each filled slot could count for (done ∪ starred options).
  const slotClubs = new Map<SrDist, Set<Club>>();
  for (const d of SR_DISTANCES) {
    const c = new Set<Club>();
    for (const r of done.get(d) ?? []) r.clubs.forEach((x) => c.add(x));
    for (const b of starred.get(d) ?? []) (b.club === 'BOTH' ? BOTH : [b.club]).forEach((x) => c.add(x));
    if (c.size) slotClubs.set(d, c);
  }
  const filled = slotClubs.size;
  const common = BOTH.filter((c) => [...slotClubs.values()].every((s) => s.has(c)));
  const mixed = filled > 1 && common.length === 0;
  const srDone = done.size === 4 && !mixed;
  const clubName = (c: Club) => (c === 'HAR' ? 'HAR' : 'ΛΕ.ΠΟ.Τ.Ε.');

  function slot(dist: SrDist) {
    const color = COLOR[dist];
    const doneList = [...(done.get(dist) ?? [])].sort((a, b) => a.date.getTime() - b.date.getTime());
    const starList = [...(starred.get(dist) ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    // Several ★ for one distance: the next one still ahead, else the last one, plus «+N».
    const pick = starList.find((b) => startOfDay(new Date(b.date)) >= today) ?? starList[starList.length - 1];
    const isDone = doneList.length > 0;
    const when = isDone ? doneList[0].date : pick ? new Date(pick.date) : null;
    const has = when !== null;
    const pastStar = !isDone && !!when && startOfDay(when) < today;
    const extra = isDone ? 0 : starList.length - 1;
    const clubs = slotClubs.get(dist);
    const tag = mixed && clubs && clubs.size === 1 ? clubName([...clubs][0]) : null;

    const body = (
      <>
        <span className="block text-xs font-extrabold leading-[1.1]" style={{ color: isDone ? '#fff' : color }}>
          {dist}
        </span>
        <span
          className={`block truncate text-[11px] leading-[1.2] ${isDone ? 'font-extrabold' : 'font-semibold'}`}
          style={{ color: !has ? '#5E7E9E' : pastStar ? 'rgba(255,255,255,0.54)' : '#fff' }}
        >
          {when ? `${isDone ? '✓ ' : ''}${dM(when)}${extra > 0 ? ` +${extra}` : ''}` : '—'}
        </span>
        {mixed && (
          <span className="block truncate text-[8.5px] font-bold leading-[1.2]" style={{ color: '#FFB74D' }}>
            {tag ?? ' '}
          </span>
        )}
      </>
    );
    const cls = 'flex-1 min-w-0 py-[3px] rounded-lg border text-center';
    const style = {
      background: isDone ? `${color}46` : has ? `${color}1C` : 'transparent',
      borderColor: has ? color : '#23476B',
    };
    if (!when) return <div key={dist} className={cls} style={style}>{body}</div>;
    return (
      <button
        key={dist}
        type="button"
        onClick={() => onJump(when)}
        aria-label={`${dist} km, ${isDone ? '✓' : '★'} ${when.toLocaleDateString()}`}
        className={`${cls} hover:brightness-125 transition-[filter]`}
        style={style}
      >
        {body}
      </button>
    );
  }

  return (
    <div className="mt-1.5 mb-1 rounded-[10px] pl-2.5 pr-2 py-2" style={{ background: '#0A2A4D' }}>
      <div className="flex items-stretch gap-1">
        <button
          type="button"
          onClick={() => setHint((h) => !h)}
          aria-expanded={hint}
          className="w-[74px] flex-shrink-0 flex flex-col justify-center text-left"
        >
          <span className="whitespace-nowrap text-[11px] font-bold leading-[1.2]" style={{ color: '#9FB3C8' }}>
            {t('srPlan')} <span className="text-[10px] opacity-60">ⓘ</span>
          </span>
          <span
            className="truncate text-[11px] font-extrabold leading-[1.3]"
            style={{ color: srDone ? '#69F0AE' : mixed ? '#FFB74D' : '#FFD54F' }}
          >
            {srDone ? 'SR ✓' : mixed ? `⚠ ${t('srMixed')}` : `★ ${filled}/4`}
          </span>
        </button>
        {SR_DISTANCES.map(slot)}
      </div>
      {hint && (
        <p className="mt-2 text-xs leading-snug text-white/70">
          {mixed ? t('srMixedHint') : t('srPlanHint')}
        </p>
      )}
    </div>
  );
}
