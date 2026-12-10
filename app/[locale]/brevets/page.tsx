'use client';

import { useEffect, useState } from 'react';
import { db } from '@/app/lib/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import BrevetCard from '@/app/components/BrevetCard';
import { useInterestedBrevets } from '@/app/lib/useInterestedBrevets';
import { normalizeGpxUrl } from '@/app/lib/gpxDates';
import { Link } from '@/i18n/navigation';
import { useTranslations, useLocale } from 'next-intl';

const globeButtonStyle = `
  @keyframes globeSpin {
    0%, 100% { transform: scaleX(1) rotate(0deg); }
    25%      { transform: scaleX(0.55) rotate(-3deg); }
    50%      { transform: scaleX(1) rotate(0deg); }
    75%      { transform: scaleX(0.55) rotate(3deg); }
  }
  .globe-spin-img {
    animation: globeSpin 4s ease-in-out infinite;
    transform-origin: center;
  }
  @keyframes globeShineSweep {
    0%   { transform: translateX(-120%) rotate(20deg); opacity: 0; }
    8%   { opacity: 0.9; }
    20%  { transform: translateX(120%) rotate(20deg); opacity: 0; }
    100% { transform: translateX(120%) rotate(20deg); opacity: 0; }
  }
  .globe-shine {
    position: absolute;
    top: -50%;
    left: 0;
    width: 40%;
    height: 200%;
    background: linear-gradient(90deg, transparent, rgba(255,255,255,0.85), transparent);
    animation: globeShineSweep 4s ease-in-out infinite;
    pointer-events: none;
  }
`;

const scrollStyle = `
  @keyframes brevScroll {
    0% { transform: translateX(0); }
    100% { transform: translateX(-50%); }
  }
  .brevet-scroll {
    animation: brevScroll 35s linear infinite;
  }
  .brevet-scroll:hover {
    animation-play-state: paused;
  }
  @keyframes haloFade {
    0%, 100% { opacity: 0.4; }
    50%       { opacity: 1; }
  }
  .brevet-halo {
    border: 1.5px solid rgba(6,182,212,0.6);
  }
  .brevet-halo-glow {
    animation: haloFade 2.8s ease-in-out infinite;
    will-change: opacity;
  }
`;

// ── Module-level cache ─────────────────────────────────────────────
// Brevets are cached per year ('all' = every year), so switching year only
// fetches that year's docs instead of the whole all_brevets collection.
const cachedBrevets = new Map<string, { data: Brevet[]; ts: number }>();
let cachedClubs: Record<string, string> = {};
let cachedLogos: Record<string, string> = {};
const CACHE_TTL = 10 * 60 * 1000;

interface Brevet {
  id: string;
  title: string;
  distance: number;
  date: string;
  organizer: string;
  organizerId: string;
  organizerLogo: string;
  coOrganizerId: string;
  start: string;
  ascent: number;
  certification: string;
  type: string;
  gpxUrl: string;
  imageUrl: string;
  difficultyLabel: string;
  difficultyColor: string;
  allowPreRide: boolean;
  allowPostRide: boolean;
  entryCost: number;
  hasMedal: boolean;
  medalCost: number;
}

const NOMINAL_DISTANCE_BANDS: Record<number, [number, number]> = {
  200:  [189, 225],
  300:  [289, 325],
  400:  [389, 425],
  600:  [589, 625],
  1000: [989, 1025],
};

function distanceBucket(d: number): string {
  if (d < NOMINAL_DISTANCE_BANDS[200][0])  return '<200';
  if (d > NOMINAL_DISTANCE_BANDS[1000][1]) return '1000+';
  for (const cat of [1000, 600, 400, 300]) {
    if (d >= NOMINAL_DISTANCE_BANDS[cat][0]) return String(cat);
  }
  return '200';
}

type CertCategory = 'ACP' | 'HAR' | 'BOTH';

function certCategory(b: Brevet): CertCategory {
  const certNorm = b.certification.toUpperCase().replace(/\./g, '').trim();
  const isCoOrganized = certNorm === 'BOTH' || (!!b.coOrganizerId && b.coOrganizerId !== '0');
  if (isCoOrganized) return 'BOTH';
  if (certNorm === 'HAR') return 'HAR';
  return 'ACP';
}

function getDifficultyLabel(bdi: number): { label: string; color: string } {
  if (bdi < 4)  return { label: 'ΕΥΚΟΛΟ',       color: '#2E7D32' };
  if (bdi < 7)  return { label: 'ΜΕΤΡΙΟ',        color: '#F9A825' };
  if (bdi < 10) return { label: 'ΔΥΣΚΟΛΟ',       color: '#E65100' };
  if (bdi < 14) return { label: 'ΠΟΛΥ ΔΥΣΚΟΛΟ', color: '#D32F2F' };
  if (bdi < 19) return { label: 'ΑΚΡΑΙΟ',        color: '#6A1B9A' };
  return         { label: 'ΘΡΥΛΙΚΟ',             color: '#1A1A1A' };
}

function computeBDI(wcs: number, km: number, ascent: number): number {
  if (km <= 0) return 0;
  if (wcs > 0) {
    const distBase = Math.log(km / 100 + 1) * 2.2;
    return distBase + wcs / 1403;
  }
  return (km / 100) * (1 + ascent / (km * 8));
}

export default function BrevetsPage() {
  const t = useTranslations('brevets');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  const [brevets, setBrevets] = useState<Brevet[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<number | null>(new Date().getFullYear());
  const yearOptions = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() + 1 - i);
  const [difficultyFilter, setDifficultyFilter] = useState<string | null>(null);
  const [monthFilter, setMonthFilter] = useState<number | null>(null);
  const [certFilter, setCertFilter] = useState<CertCategory | null>(null);
  const [organizerFilter, setOrganizerFilter] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('organizer');
  });
  const [isOrganizerView, setIsOrganizerView] = useState(false);
  const [myOrganizerClubId, setMyOrganizerClubId] = useState<string | null>(null);
  const { isInterested, toggle: toggleFavorite } = useInterestedBrevets();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const orgId = params.get('organizer');
    if (orgId) {
      setIsOrganizerView(true);
      setMyOrganizerClubId(orgId);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = yearFilter === null ? 'all' : String(yearFilter);
    async function fetchAll() {
      try {
        const hit = cachedBrevets.get(cacheKey);
        if (hit && Date.now() - hit.ts < CACHE_TTL) {
          setBrevets(hit.data);
          setLoading(false);
          return;
        }
        setLoading(true);

        if (Object.keys(cachedClubs).length === 0) {
          const clubsSnapshot = await getDocs(collection(db, 'clubs'));
          clubsSnapshot.forEach((doc) => {
            const d = doc.data();
            cachedClubs[doc.id] = d.CLUB_NAME_SHORT_EN || d.CLUB_NAME_SHORT_GR || doc.id;
            cachedLogos[doc.id] = `/logos/${doc.id}.png`;
          });
        }

        // info.date is an ISO string ("2026-05-10T07:00:00+03:00"), so a
        // string range on it selects one year. Upper bound is the next year's
        // prefix so that 31 December (e.g. "2026-12-31T…") is included.
        const snapshot = await getDocs(
          yearFilter === null
            ? collection(db, 'all_brevets')
            : query(
                collection(db, 'all_brevets'),
                where('info.date', '>=', `${yearFilter}-01-01`),
                where('info.date', '<', `${yearFilter + 1}-01-01`),
              ),
        );
        if (cancelled) return;
        const data: Brevet[] = [];

        snapshot.forEach((doc) => {
          const d = doc.data();
          const info  = d.info  || {};
          const route = d.route || {};
          const extra = d.extra || {};

          const km     = parseInt(info.distance?.toString()  ?? '0') || 0;
          const ascent = parseInt(route.ascent?.toString()   ?? '0') || 0;
          const wcs    = parseFloat(route.wcs?.toString()    ?? '0') || 0;
          const bdi    = computeBDI(wcs, km, ascent);
          const { label, color } = getDifficultyLabel(bdi);

          let parsedDate = '';
          try {
            const dateStr = info.date?.toString() ?? '';
            const d2 = new Date(dateStr.split('+')[0]);
            if (!isNaN(d2.getTime())) parsedDate = d2.toISOString();
          } catch { parsedDate = ''; }

          const orgId   = info.organizerId?.toString()   ?? '';
          const coOrgId = info.coOrganizerId?.toString() ?? '';

          const certNorm    = (info.certification?.toString() ?? '').toUpperCase().replace(/[.\s]/g, '');
          const harFallback = certNorm.includes('HAR');

          data.push({
            id:              doc.id,
            title:           info.title?.toString() ?? doc.id,
            distance:        km,
            date:            parsedDate,
            organizer:       cachedClubs[orgId] ?? '',
            organizerId:     orgId,
            organizerLogo:   cachedLogos[orgId] ?? '/logos/000000.png',
            coOrganizerId:   coOrgId,
            start:           route.start?.toString() ?? '',
            ascent,
            certification:   info.certification?.toString() ?? '',
            type:            info.type?.toString() ?? 'BRM',
            gpxUrl:          normalizeGpxUrl(route.gpxUrl?.toString() ?? ''),
            imageUrl:        extra.imageUrl?.toString() ?? '',
            difficultyLabel: label,
            difficultyColor: color,
            allowPreRide:    extra.allowPreRide  !== undefined ? !!extra.allowPreRide  : harFallback,
            allowPostRide:   extra.allowPostRide !== undefined ? !!extra.allowPostRide : harFallback,
            entryCost:       parseFloat(extra.entryCost?.toString() ?? '0') || 0,
            hasMedal:        extra.hasMedal === true,
            medalCost:       parseFloat(extra.medalCost?.toString() ?? '0') || 0,
          });
        });

        data.sort((a, b) => {
          if (!a.date) return 1;
          if (!b.date) return -1;
          return new Date(a.date).getTime() - new Date(b.date).getTime();
        });

        cachedBrevets.set(cacheKey, { data, ts: Date.now() });
        setBrevets(data);

      } catch (e) {
        console.error('Error fetching data:', e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchAll();
    return () => { cancelled = true; };
  }, [yearFilter]);

  const filtered = brevets.filter((b) => {
    const matchDist      = filter === null || distanceBucket(b.distance) === filter;
    const matchYear      = yearFilter === null || new Date(b.date).getFullYear() === yearFilter;
    const matchMonth     = monthFilter === null || new Date(b.date).getMonth() + 1 === monthFilter;
    const matchDiff      = difficultyFilter === null || b.difficultyLabel === difficultyFilter;
    const matchCert      = certFilter === null || certCategory(b) === certFilter;
    const matchOrganizer = organizerFilter === null || b.organizerId === organizerFilter;
    const matchSearch    = search === '' ||
      b.title.toLowerCase().includes(search.toLowerCase()) ||
      b.start.toLowerCase().includes(search.toLowerCase()) ||
      b.organizer.toLowerCase().includes(search.toLowerCase());
    return matchDist && matchYear && matchMonth && matchDiff && matchCert && matchOrganizer && matchSearch;
  });

  const hasCoOrg = (b: Brevet) =>
    b.coOrganizerId && b.coOrganizerId !== '' && b.coOrganizerId !== '0';

  const enabled = usePageEnabled('brevets');
  if (enabled === null) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (enabled === false) return <ComingSoon label="Brevets" />;

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-5xl mx-auto">

        {/* ── BREVETS ΤΟΥ ΜΗΝΑ SCROLLER ── */}
        {(() => {
          const now = new Date();
          const thisMonth = now.getMonth();
          const thisYear  = now.getFullYear();
          const monthBrevets = brevets.filter(b => {
            if (!b.date) return false;
            const d = new Date(b.date);
            return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
          });

          if (monthBrevets.length === 0 || loading) return null;

          const monthName = now.toLocaleDateString(dateLocale, { month: 'long' });
          const doubled   = [...monthBrevets, ...monthBrevets];

          return (
            <div className="mb-10 -mx-6 overflow-hidden py-14">
              <style>{scrollStyle}</style>

              {/* Title */}
              <div className="px-6 mb-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-white/70 text-sm font-bold tracking-widest uppercase">
                  {t('monthlyTitle', { month: monthName })}
                </span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              {/* Scrolling cards */}
              <div className="w-full overflow-hidden">
                <div className="flex brevet-scroll gap-4 w-max px-6 py-11">
                  {doubled.map((b, i) => {
                    const hasImage = b.imageUrl && b.imageUrl.length > 0;
                    const dateObj  = b.date ? new Date(b.date) : null;
                    const dateStr  = dateObj
                      ? dateObj.toLocaleDateString(dateLocale, {
                          day: 'numeric', month: 'short',
                        })
                      : '';
                    const timeStr  = dateObj && !isNaN(dateObj.getTime())
                      ? dateObj.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })
                      : '';
                    const isPast = !!dateObj && !isNaN(dateObj.getTime()) && dateObj.getTime() < now.getTime();

                    return (
                      <Link
                        key={i}
                        href={`/brevets/${b.id}`}
                        className="brevet-halo flex-shrink-0 w-52 h-32 rounded-2xl
                          relative transition-all no-underline block"
                      >
                        {/* GPU-composited glow layer — animates opacity only */}
                        <div
                          className="brevet-halo-glow absolute -inset-[3px] rounded-2xl pointer-events-none"
                          style={{
                            boxShadow: '0 0 18px 5px rgba(6,182,212,0.6), 0 0 48px 10px rgba(6,182,212,0.2)',
                          }}
                        />
                        {/* Inner div clips the background image to rounded corners */}
                        <div
                          className="absolute inset-0 rounded-2xl overflow-hidden"
                          style={hasImage ? {
                            backgroundImage: `url(${b.imageUrl})`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                          } : {
                            backgroundColor: 'rgba(255,255,255,0.04)',
                          }}
                        >
                          {/* Gradient overlay */}
                          <div className="absolute inset-0 bg-gradient-to-t
                            from-[#0A1628] via-[#0A1628]/60 to-transparent" />
                          {isPast && (
                            <div className="absolute inset-0 bg-[#0A1628]/55" />
                          )}
                        </div>

                        {/* Completed ribbon */}
                        {isPast && (
                          <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none overflow-hidden rounded-2xl">
                            <div className="-rotate-[32deg] bg-black/75 border-y border-white/15 w-[150%] py-1 text-center">
                              <span className="text-white/85 text-[10px] font-black tracking-[0.2em] uppercase">
                                {t('monthlyCompleted')}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Distance badge */}
                        <div className="absolute top-2 right-2 z-10">
                          <span className="bg-cyan-500/80 text-black text-xs
                            font-black px-2 py-0.5 rounded-full">
                            {b.distance}km
                          </span>
                        </div>

                        {/* Organizer logo */}
                        <div className="absolute top-2 left-2 z-10">
                          <img loading="lazy"
                            src={b.organizerLogo}
                            alt={b.organizer}
                            className="w-8 h-8 object-contain rounded-full
                              bg-white/10 backdrop-blur-sm"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = '/logos/000000.png';
                            }}
                          />
                        </div>

                        {/* Content */}
                        <div className="absolute bottom-0 left-0 right-0 p-3 z-10">
                          <div className="text-white font-bold text-sm
                            leading-tight truncate drop-shadow-md">
                            {b.title}
                          </div>
                          <div className="flex items-center justify-between mt-1">
                            <span className="text-white/50 text-xs">
                              {dateStr}{timeStr && `, 🕐 ${timeStr}`}
                            </span>
                            <span className="text-white/40 text-xs">📍 {b.start}</span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* ── HEADER ── */}
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white mb-2">
              {t('heading')}
            </h1>
            <p className="text-white/50">
              {t('subheading')}
            </p>
          </div>
          <Link
            href={`/brevets/overview?year=${yearFilter ?? new Date().getFullYear()}`}
            className="flex flex-col items-center gap-1.5 text-xs font-bold px-4 py-3 rounded-xl
              transition-all hover:bg-cyan-500/20 no-underline"
            style={{
              color: '#06b6d4',
              border: '1px solid rgba(6,182,212,0.3)',
              background: 'rgba(6,182,212,0.08)',
            }}
          >
            <style>{globeButtonStyle}</style>
            <span className="relative w-[72px] h-[72px] flex-shrink-0 overflow-hidden rounded-full">
              <img src="/hellas.png" alt="" className="globe-spin-img w-full h-full object-contain" />
              <span className="globe-shine" />
            </span>
            {t('mapButton')}
          </Link>
        </div>

        {/* ── FILTERS ── */}
        <div className="flex flex-col gap-4 mb-8">

          <div className="flex flex-col sm:flex-row gap-4">
            <input
              type="text"
              placeholder={t('searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-white/5 border border-white/10 text-white
                placeholder-white/30 rounded-xl px-4 py-3 text-sm
                focus:outline-none focus:border-cyan-500/50"
            />
            <select
              value={yearFilter ?? ''}
              onChange={(e) => setYearFilter(parseInt(e.target.value) || null)}
              className="bg-white/5 border border-white/10 text-white rounded-xl
                px-4 py-3 text-sm focus:outline-none focus:border-cyan-500/50"
              style={{ colorScheme: 'dark' }}
            >
              <option value="" style={{ background: '#0A1628', color: '#fff' }}>{t('yearAll')}</option>
              {yearOptions.map((y) => (
                <option key={y} value={y} style={{ background: '#0A1628', color: '#fff' }}>{y}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-white/30 text-xs w-16">{t('distanceLabel')}</span>
            {[null, '<200', '200', '300', '400', '600', '1000', '1000+'].map((d) => (
              <button
                key={d ?? 'all'}
                onClick={() => setFilter(d)}
                className={`px-4 py-2 rounded-full text-sm font-bold transition-colors ${
                  filter === d
                    ? 'bg-cyan-500 text-black'
                    : 'bg-white/5 text-white/60 hover:text-white border border-white/10'
                }`}
              >
                {d === null ? t('all') : `${d}km`}
              </button>
            ))}
          </div>

          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-white/30 text-xs w-16">{t('difficultyLabel')}</span>
            {[
              { label: null,             display: t('difficultyAll'), color: null },
              { label: 'ΕΥΚΟΛΟ',        display: t('diffEasy'),      color: '#2E7D32' },
              { label: 'ΜΕΤΡΙΟ',        display: t('diffMedium'),    color: '#F9A825' },
              { label: 'ΔΥΣΚΟΛΟ',       display: t('diffHard'),      color: '#E65100' },
              { label: 'ΠΟΛΥ ΔΥΣΚΟΛΟ', display: t('diffVeryHard'),  color: '#D32F2F' },
              { label: 'ΑΚΡΑΙΟ',        display: t('diffExtreme'),   color: '#6A1B9A' },
            ].map((d) => (
              <button
                key={d.display}
                onClick={() => setDifficultyFilter(d.label)}
                className={`px-3 py-2 rounded-full text-xs font-bold transition-colors border ${
                  difficultyFilter === d.label
                    ? 'border-transparent text-white'
                    : 'bg-white/5 text-white/60 hover:text-white border-white/10'
                }`}
                style={difficultyFilter === d.label ? { backgroundColor: d.color ?? '#06b6d4' } : {}}
              >
                {d.display}
              </button>
            ))}
          </div>

          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-white/30 text-xs w-16">{t('monthLabel')}</span>
            {[
              { value: null, label: t('monthAll') },
              ...t.raw('months').map((label: string, i: number) => ({ value: i + 1, label })),
            ].map((m) => (
              <button
                key={m.label}
                onClick={() => setMonthFilter(m.value)}
                className={`px-3 py-2 rounded-full text-xs font-bold transition-colors ${
                  monthFilter === m.value
                    ? 'bg-cyan-500 text-black'
                    : 'bg-white/5 text-white/60 hover:text-white border border-white/10'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {isOrganizerView ? (
            <div className="flex items-center justify-between
              bg-purple-500/10 border border-purple-400/30 rounded-xl px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-purple-300 text-sm">🏁</span>
                <span className="text-purple-300 text-sm font-medium">
                  {t('organizerViewBanner')}
                </span>
              </div>
              <button
                onClick={() => {
                  setIsOrganizerView(false);
                  setOrganizerFilter(null);
                  window.history.replaceState({}, '', '/brevets');
                }}
                className="text-xs text-purple-300 hover:text-white
                  border border-purple-400/30 hover:border-purple-400
                  px-3 py-1.5 rounded-lg transition-all"
              >
                {t('seeAll')}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-white/30 text-xs w-16 flex-shrink-0">{t('certLabel')}</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setCertFilter(null)}
                  className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-bold
                    transition-colors border ${
                    certFilter === null
                      ? 'bg-cyan-500 text-black border-transparent'
                      : 'bg-white/5 text-white/60 hover:text-white border-white/10'
                  }`}
                >
                  {t('all')}
                </button>
                {([
                  { value: 'ACP' as const,  logo: '/logos/LogoAudax-2022.png', label: 'ACP', bg: '#fff' },
                  { value: 'HAR' as const,  logo: '/logos/har_logo3.png',      label: 'HAR', bg: undefined },
                  { value: 'BOTH' as const, logo: '/logos/both.png',           label: 'ACP+HAR', bg: undefined },
                ]).map((c) => {
                  const isSelected = certFilter === c.value;
                  return (
                    <button
                      key={c.value}
                      onClick={() => setCertFilter(isSelected ? null : c.value)}
                      title={c.label}
                      className={`flex-shrink-0 w-14 h-14 rounded-full transition-all border-2 overflow-hidden ${
                        isSelected
                          ? 'border-cyan-500 scale-110 shadow-lg shadow-cyan-500/30'
                          : 'border-white/10 hover:border-white/40 hover:scale-105'
                      }`}
                      style={{ background: c.bg ?? 'rgba(255,255,255,0.05)' }}
                    >
                      <img loading="lazy"
                        src={c.logo}
                        alt={c.label}
                        className="w-full h-full object-contain"
                        style={c.bg ? { padding: 6 } : undefined}
                        onError={(e) => { (e.target as HTMLImageElement).src = '/logos/000000.png'; }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        </div>

        {!loading && (
          <p className="text-white/50 text-sm mb-4">
            {t('brevetsCountFiltered', { filtered: filtered.length, total: brevets.length })}
          </p>
        )}

        {/* ── CONTENT ── */}
        {loading ? (
          <div className="flex items-center justify-center py-24">
            <div className="text-center">
              <div className="w-8 h-8 border-2 border-cyan-500
                border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <p className="text-white/50 text-sm">{t('loadingText')}</p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-24">
            <p className="text-white/30 text-lg">{t('noneFound')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {filtered.map((b) => (
              <BrevetCard
                key={b.id}
                b={b}
                hasCoOrg={!!hasCoOrg(b)}
                isFavorite={isInterested(b.id)}
                onToggleFavorite={toggleFavorite}
              />
            ))}
          </div>
        )}

      </div>
    </div>
  );
}