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

interface Review {
  riders: number; newRiders: number; km: number; brevets: number; ascent: number; srRiders: number;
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
  const myHistory = useMyHistory();

  useEffect(() => {
    if (!festive) return;
    let cancelled = false;
    fetch(`/api/year-review/${year}`)
      .then((r) => r.json())
      .then((d) => { if (!cancelled && d?.review) setReview(d.review); })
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

  if (!festive || !review) return null;

  const n = (v: number) => v.toLocaleString(numLocale);
  const stats: [string, string][] = [
    [n(review.km), t('statKm')],
    [n(review.brevets), t('statBrevets')],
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

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5 text-center">
          {stats.map(([value, label]) => (
            <div key={label}>
              <div className="text-2xl sm:text-3xl font-bold text-white tabular-nums">{value}</div>
              <div className="text-white/50 text-xs sm:text-sm mt-1">{label}</div>
            </div>
          ))}
        </div>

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
