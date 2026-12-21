'use client';

// Holiday card on the home page: «Καλές Γιορτές — Το 2026 σε αριθμούς».
// Community totals for the year from /api/year-review/{year}; for a signed-in
// rider also their own year from history_raw. Shown only in the holiday
// window (app/lib/festive.ts), so nothing to remove afterwards.

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { reviewYear, useFestive } from '@/app/lib/festive';
import { useMyHistory } from '@/app/lib/useMyHistory';
import { db } from '@/app/lib/firebase';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { badgeColor, BADGE_TEXT } from '@/app/lib/brevetSchedule';

interface Review {
  riders: number; newRiders: number; km: number; ascent: number; srRiders: number;
  events: number | null; // brevets held that year
  finishes: number;      // rider finishes (one per rider per brevet)
}

interface FirstBrevet {
  id: string; title: string; distance: number; type: string; start: string;
  when: Date; days: number; sameDay: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// The first brevet of the new year (in December), or the next one still to
// come (in January), plus how many more start the same day.
async function fetchFirstBrevet(from: string): Promise<FirstBrevet | null> {
  const snap = await getDocs(query(collection(db, 'all_brevets'),
    where('info.date', '>=', from), orderBy('info.date'), limit(8)));
  const list = snap.docs.map((doc) => {
    const d = doc.data();
    const info = d.info ?? {}, route = d.route ?? {};
    const day = (info.date?.toString() ?? '').slice(0, 10);
    const [y, m, dd] = day.split('-').map(Number);
    const [hh, mm] = (info.startTime?.toString() || '07:00').split(':').map(Number);
    return {
      id: doc.id, day,
      title: info.title?.toString() ?? doc.id,
      distance: parseInt(info.distance?.toString() ?? '0') || 0,
      type: info.type?.toString() || 'BRM',
      start: route.start?.toString() ?? '',
      when: new Date(y, (m || 1) - 1, dd || 1, hh || 7, mm || 0),
    };
  }).filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.day));
  if (!list.length) return null;
  const first = list[0];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const startDay = new Date(first.when); startDay.setHours(0, 0, 0, 0);
  return {
    ...first,
    days: Math.round((startDay.getTime() - today.getTime()) / 86400000),
    sameDay: list.filter((b) => b.day === first.day).length - 1,
  };
}

const LIGHTS = ['#FFD54F', '#FF5252', '#69F0AE', '#4FC3F7'];
const BULBS = 28;
const SWAGS = 4;   // the wire dips four times across the card
const SAG = 12;    // px
const wireY = (x: number) => 2 + SAG * Math.sin(Math.PI * SWAGS * x) ** 2;

const certified = (s: string) => s !== '' && s !== 'null' && s !== '---';

export default function YearReviewCard() {
  const t = useTranslations('festive');
  const locale = useLocale();
  const numLocale = locale === 'el' ? 'el-GR' : 'en-GB';
  const festive = useFestive();
  const year = reviewYear();
  const [review, setReview] = useState<Review | null>(null);
  const [first, setFirst] = useState<FirstBrevet | null>(null);
  const myHistory = useMyHistory();

  useEffect(() => {
    if (!festive) return;
    let cancelled = false;
    fetch(`/api/year-review/${year}`)
      .then((r) => r.json())
      .then((d) => { if (!cancelled && d?.review) setReview(d.review); })
      .catch(() => {});
    const from = festive === 'xmas' ? `${year + 1}-01-01` : isoDay(new Date());
    fetchFirstBrevet(from)
      .then((b) => { if (!cancelled) setFirst(b); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [festive, year]);

  // The rider's own year, counted the same way as the Pantheon totals; SR per
  // club (200+300+400+600 all certified by the same club).
  const mine = useMemo(() => {
    const events = myHistory?.[String(year)];
    if (!events?.length) return null;
    const acp = new Set<number>(), har = new Set<number>();
    let km = 0, ascent = 0;
    for (const e of events) {
      km += e.d; ascent += e.as;
      if (certified(e.acp)) acp.add(e.d);
      if (certified(e.har)) har.add(e.d);
    }
    const sr = (s: Set<number>) => [200, 300, 400, 600].every((d) => s.has(d));
    const srClubs = [sr(acp) ? 'ACP' : '', sr(har) ? 'HAR' : ''].filter(Boolean);
    return { km: Math.round(km), brevets: events.length, ascent: Math.round(ascent), srClubs };
  }, [myHistory, year]);

  if (!festive || (!review && !first)) return null;

  const n = (v: number) => v.toLocaleString(numLocale);
  // Brevets held, with the rider finishes under it: 2.400 «brevets» would read
  // as 2.400 events. Older cached stats have no event count: finishes alone.
  const brevetsStat: [string, string, string?] = review?.events
    ? [n(review.events), t('statBrevets'), t('statFinishesSub', { n: n(review.finishes) })]
    : [n(review?.finishes ?? 0), t('statFinishes')];
  const stats: [string, string, string?][] = !review ? [] : [
    [n(review.km), t('statKm')],
    brevetsStat,
    [n(review.riders), t('statRiders')],
    [n(review.newRiders), t('statNewRiders')],
    [n(review.ascent), t('statAscent')],
    [n(review.srRiders), t('statSr')],
  ];

  return (
    <section className="relative mb-12 rounded-2xl border border-white/10 bg-gradient-to-br from-[#0D2846] to-[#0A1628] overflow-hidden">
      <style>{`
        @keyframes grcCardBulb { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
        .grc-card-bulb { animation: grcCardBulb 2.4s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .grc-card-bulb { animation: none; } }
      `}</style>

      {/* A string of lights hanging along the top edge, like the routes on the
          cards: x in % of the width, y in px, so bulbs sit on the wire. */}
      <svg className="absolute top-0 left-0 w-full" style={{ height: SAG + 6 }} viewBox={`0 0 100 ${SAG + 6}`}
        preserveAspectRatio="none" aria-hidden>
        <polyline fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={1} vectorEffect="non-scaling-stroke"
          points={Array.from({ length: 121 }, (_, i) => `${i / 1.2},${wireY(i / 120)}`).join(' ')} />
      </svg>
      {Array.from({ length: BULBS }, (_, i) => {
        const x = (i + 0.5) / BULBS;
        const c = LIGHTS[i % LIGHTS.length];
        return (
          <span key={i} aria-hidden className="grc-card-bulb absolute block w-1.5 h-2.5 rounded-full -translate-x-1/2"
            style={{ left: `${x * 100}%`, top: wireY(x), background: c, boxShadow: `0 0 8px 2px ${c}88`, animationDelay: `${-(i % 4) * 0.6}s` }} />
        );
      })}

      <div className="px-6 pt-10 pb-6 sm:px-8">
        <div className="text-center mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">
            {festive === 'xmas' ? t('titleXmas') : t('titleNewYear', { next: year + 1 })}
          </h2>
          <p className="text-cyan-400 text-sm font-bold tracking-widest uppercase mt-2">
            {t('subtitle', { year })}
          </p>
        </div>

        {review && <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5 text-center">
          {stats.map(([value, label, sub]) => (
            <div key={label}>
              <div className="text-2xl sm:text-3xl font-bold text-white tabular-nums">{value}</div>
              <div className="text-white/50 text-xs sm:text-sm mt-1">{label}</div>
              {sub && <div className="text-white/35 text-[11px] sm:text-xs mt-0.5">{sub}</div>}
            </div>
          ))}
        </div>}

        {first && (
          <Link href={`/brevets/${encodeURIComponent(first.id)}`}
            className="mt-6 flex items-center gap-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-cyan-500/40 px-4 py-3 transition-colors">
            <div className="shrink-0 rounded-lg px-2.5 py-1 font-bold text-lg leading-none text-center"
              style={{ background: badgeColor({ ...first, date: '' }), color: BADGE_TEXT }}>
              {first.distance}<span className="text-xs ml-0.5">km</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-cyan-400 text-[11px] font-bold tracking-widest uppercase">
                {festive === 'xmas' ? t('firstTitle', { next: year + 1 }) : t('nextTitle')}
              </div>
              <div className="text-white font-bold sm:truncate">{first.title}</div>
              <div className="text-white/50 text-xs sm:truncate">
                <span className="sm:hidden text-white font-bold">{t('inDays', { days: first.days })} · </span>
                {first.when.toLocaleDateString(numLocale, { weekday: 'short', day: 'numeric', month: 'long' })}
                {first.start ? ` · ${first.start}` : ''}
                {first.sameDay > 0 ? ` · ${t('moreSameDay', { n: first.sameDay })}` : ''}
              </div>
            </div>
            <div className="hidden sm:block shrink-0 text-right">
              <div className="text-white font-bold text-sm whitespace-nowrap">{t('inDays', { days: first.days })}</div>
            </div>
          </Link>
        )}

        {mine && (
          <div className="mt-6 rounded-xl bg-white/5 border border-cyan-500/20 px-4 py-3 text-center text-sm text-white/80">
            <span className="font-bold text-cyan-400">{t('mineTitle')}</span>{' '}
            {t('mineLine', { km: n(mine.km), brevets: mine.brevets, ascent: n(mine.ascent) })}
            {mine.srClubs.length > 0 && (
              <span className="ml-1 font-bold text-[#FFD54F]">
                · {t('mineSr', { clubs: mine.srClubs.join(' + ') })}
              </span>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-white/50 text-sm">{t('wish')}</p>
          <Link href="/pantheon" className="text-cyan-400 hover:text-cyan-300 text-xs font-bold tracking-wider">
            {t('toPantheon')}
          </Link>
        </div>
      </div>
    </section>
  );
}
