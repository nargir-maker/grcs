'use client';

import { Suspense, useEffect, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'next/navigation';
import { db } from '@/app/lib/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import BrevetCard from '@/app/components/BrevetCard';
import { useInterestedBrevets } from '@/app/lib/useInterestedBrevets';
import { normalizeGpxUrl } from '@/app/lib/gpxDates';
import { distanceBucket, inNextDays } from '@/app/lib/brevetSchedule';
import { useLocalPref } from '@/app/lib/useLocalPref';
import { REGIONS, parseCoords, regionForCoords, useRegionGeo } from '@/app/lib/regions';
import {
  BREVET_VIEWS, BrevetCalendar, CompactBrevetList, ViewSwitch, type BrevetView,
} from '@/app/components/BrevetScheduleViews';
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
const cachedClubs: Record<string, string> = {};
const cachedLogos: Record<string, string> = {};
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
  closeTimeIso: string;
  startCoords: string;
}

type CertCategory = 'ACP' | 'HAR' | 'BOTH';
const CERT_VALUES: readonly CertCategory[] = ['ACP', 'HAR', 'BOTH'];
const DIST_VALUES = ['<200', '200', '300', '400', '600', '1000', '1000+'];

// Difficulty labels are Greek strings; the URL uses these short keys instead.
const DIFF_KEYS: Record<string, string> = {
  easy: 'ΕΥΚΟΛΟ', medium: 'ΜΕΤΡΙΟ', hard: 'ΔΥΣΚΟΛΟ', veryhard: 'ΠΟΛΥ ΔΥΣΚΟΛΟ', extreme: 'ΑΚΡΑΙΟ',
};
const diffKeyOf = (label: string) => Object.keys(DIFF_KEYS).find((k) => DIFF_KEYS[k] === label);

// monthFilter value for «Έως · N ημ.» (running now or starting within N days).
const MONTH_NEXT = -1;
const NEXT_WINDOWS = ['7', '14', '30'] as const;

// «Περιοχή»: URL slug per region ("regionCentralGreece" → "centralgreece").
const regionSlug = (key: string) => key.replace(/^region/, '').toLowerCase();
// «Κοντά μου» radii, straight line to the start (same as the app).
const NEAR_KM = [50, 100, 150, 200] as const;

function haversineKm(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Closes a dropdown on a click outside its wrapper (setOpen: a stable state setter).
function useOutsideClose(ref: RefObject<HTMLElement | null>, open: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [ref, open, setOpen]);
}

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

const pageSpinner = (
  <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
  </div>
);

// useSearchParams needs a Suspense boundary for the prerendered route.
export default function BrevetsPage() {
  return (
    <Suspense fallback={pageSpinner}>
      <BrevetsPageInner />
    </Suspense>
  );
}

function BrevetsPageInner() {
  const t = useTranslations('brevets');
  const tr = useTranslations('brevetsOverview'); // region names
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  const sp = useSearchParams();
  const nowYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 5 }, (_, i) => nowYear + 1 - i);
  const minYear = yearOptions[yearOptions.length - 1];
  const maxYear = yearOptions[0];

  const [brevets, setBrevets] = useState<Brevet[]>([]);
  const [loading, setLoading] = useState(true);

  // ── Filters — initial values come from the URL so a filtered list can be shared ──
  const [filter, setFilter] = useState<string | null>(() => {
    const v = sp.get('dist');
    return v && DIST_VALUES.includes(v) ? v : null;
  });
  const [search, setSearch] = useState(() => sp.get('q') ?? '');
  const [yearFilter, setYearFilter] = useState<number | null>(() => {
    const v = sp.get('year');
    if (v === 'all') return null;
    const y = v ? parseInt(v) : NaN;
    return yearOptions.includes(y) ? y : nowYear;
  });
  const [difficultyFilter, setDifficultyFilter] = useState<string | null>(() =>
    DIFF_KEYS[sp.get('diff') ?? ''] ?? null);
  const [monthFilter, setMonthFilter] = useState<number | null>(() => {
    const v = sp.get('month');
    if (v === 'next') return MONTH_NEXT;
    const m = v ? parseInt(v) : NaN;
    return m >= 1 && m <= 12 ? m : null;
  });
  const [certFilter, setCertFilter] = useState<CertCategory | null>(() => {
    const v = sp.get('cert') as CertCategory | null;
    return v && CERT_VALUES.includes(v) ? v : null;
  });
  const [organizerFilter, setOrganizerFilter] = useState<string | null>(() => sp.get('organizer'));
  const [isOrganizerView, setIsOrganizerView] = useState(() => !!sp.get('organizer'));
  // GeoJSON region names (REGIONS[].id); URL `region=` holds their slugs.
  const [regionFilter, setRegionFilter] = useState<string[]>(() => {
    const slugs = (sp.get('region') ?? '').split(',');
    return REGIONS.filter((r) => slugs.includes(regionSlug(r.key))).map((r) => r.id);
  });
  // «Κοντά μου» depends on this device's position, so it stays out of the URL.
  const [nearKm, setNearKm] = useState<number | null>(null);
  const [myPos, setMyPos] = useState<[number, number] | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [regionMenuOpen, setRegionMenuOpen] = useState(false);
  const regionMenuRef = useRef<HTMLDivElement>(null);
  const regionGeo = useRegionGeo(regionFilter.length > 0 || regionMenuOpen);

  // ── View + «Έως» window, remembered on this device like the app does ──
  const [view, setView] = useLocalPref<BrevetView>('brevets_view', 'cards', BREVET_VIEWS);
  const [nextDaysPref, setNextDaysPref] = useLocalPref('brevets_next_days', '14', NEXT_WINDOWS);
  const nextDays = parseInt(nextDaysPref);
  const [nextMenuOpen, setNextMenuOpen] = useState(false);
  const nextMenuRef = useRef<HTMLDivElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false); // mobile only

  // Calendar: shown month (null = default) and the picked week's Monday.
  const [calMonth, setCalMonth] = useState<number | null>(null);
  const [calWeek, setCalWeek] = useState<string | null>(null);

  const { canStar, isInterested, toggle: toggleFavorite } = useInterestedBrevets();

  // Mirror the filters into the URL (replaceState: no history entry per click).
  useEffect(() => {
    const p = new URLSearchParams();
    if (yearFilter === null) p.set('year', 'all');
    else if (yearFilter !== nowYear) p.set('year', String(yearFilter));
    if (monthFilter === MONTH_NEXT) p.set('month', 'next');
    else if (monthFilter !== null) p.set('month', String(monthFilter));
    if (filter) p.set('dist', filter);
    if (difficultyFilter) p.set('diff', diffKeyOf(difficultyFilter) ?? '');
    if (certFilter) p.set('cert', certFilter);
    if (organizerFilter) p.set('organizer', organizerFilter);
    if (regionFilter.length) {
      p.set('region', REGIONS.filter((r) => regionFilter.includes(r.id)).map((r) => regionSlug(r.key)).join(','));
    }
    if (search.trim()) p.set('q', search.trim());
    const qs = p.toString();
    const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    if (url !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, '', url);
    }
  }, [yearFilter, monthFilter, filter, difficultyFilter, certFilter, organizerFilter, regionFilter, search, nowYear]);

  useOutsideClose(nextMenuRef, nextMenuOpen, setNextMenuOpen);
  useOutsideClose(regionMenuRef, regionMenuOpen, setRegionMenuOpen);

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
            closeTimeIso:    extra.closeTimeIso?.toString() ?? '',
            startCoords:     route.startCoords?.toString() ?? '',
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

  const q = search.trim().toLowerCase();
  // Every filter except year and month / «Έως» (the calendar picks those itself).
  const matchesBase = (b: Brevet) =>
    (filter === null || distanceBucket(b.distance) === filter) &&
    (difficultyFilter === null || b.difficultyLabel === difficultyFilter) &&
    (certFilter === null || certCategory(b) === certFilter) &&
    (organizerFilter === null || b.organizerId === organizerFilter) &&
    // No start coords → no region: such brevets drop out once a region is picked.
    (regionFilter.length === 0 || regionFilter.includes(regionForCoords(b.startCoords, regionGeo) ?? '')) &&
    // Until the first position fix the list stays unfiltered (chip says «Εντοπισμός…»).
    (nearKm === null || myPos === null || (() => {
      const s = parseCoords(b.startCoords);
      return !!s && haversineKm(myPos, s) <= nearKm;
    })()) &&
    (q === '' ||
      b.title.toLowerCase().includes(q) ||
      b.start.toLowerCase().includes(q) ||
      b.organizer.toLowerCase().includes(q));

  const filtered = brevets.filter((b) => {
    const matchYear  = yearFilter === null || new Date(b.date).getFullYear() === yearFilter;
    const matchMonth = monthFilter === null
      || (monthFilter === MONTH_NEXT ? inNextDays(b, nextDays) : new Date(b.date).getMonth() + 1 === monthFilter);
    return matchYear && matchMonth && matchesBase(b);
  });

  // ── Calendar ──
  const isCalendar = view === 'calendar';
  const calYear = yearFilter ?? nowYear;
  const calSeason = brevets.filter((b) => b.date && new Date(b.date).getFullYear() === calYear && matchesBase(b));
  // Default month: the «Μήνας» filter's, else this month (current season),
  // else the season's first brevet month.
  const calMonthShown = calMonth
    ?? (monthFilter !== null && monthFilter >= 1 ? monthFilter
      : calYear === nowYear ? new Date().getMonth() + 1
      : calSeason.length ? new Date(calSeason[0].date).getMonth() + 1 : 1);
  const calMonthCount = calSeason.filter((b) => new Date(b.date).getMonth() + 1 === calMonthShown).length;
  const canCalPrev = calMonthShown > 1 || calYear > minYear;
  const canCalNext = calMonthShown < 12 || calYear < maxYear;

  // Past December / before January the calendar rolls into the next / previous season.
  function shiftCalMonth(delta: 1 | -1) {
    const next = calMonthShown + delta;
    if (next > 12) {
      if (calYear >= maxYear) return;
      setYearFilter(calYear + 1);
      setCalMonth(1);
    } else if (next < 1) {
      if (calYear <= minYear) return;
      setYearFilter(calYear - 1);
      setCalMonth(12);
    } else {
      setCalMonth(next);
    }
    setCalWeek(null);
  }

  function pickNextDays(days: (typeof NEXT_WINDOWS)[number]) {
    setNextDaysPref(days);
    setMonthFilter(MONTH_NEXT);
    // «Έως» is about the coming days, so it always looks at this season.
    setYearFilter(nowYear);
    setNextMenuOpen(false);
  }

  // «Κοντά μου» and the regions are alternatives: picking one clears the other.
  function toggleRegion(id: string) {
    setRegionFilter((cur) => (cur.includes(id) ? cur.filter((r) => r !== id) : [...cur, id]));
    setNearKm(null);
  }

  function pickNear(km: number) {
    if (nearKm === km) { setNearKm(null); return; }
    setNearKm(km);
    setRegionFilter([]);
    setLocError(null);
    if (!navigator.geolocation) { setNearKm(null); setLocError(t('nearMeNoFix')); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => setMyPos([pos.coords.latitude, pos.coords.longitude]),
      (err) => {
        // Keep an earlier fix if there is one; otherwise switch the filter off
        // instead of leaving the list unfiltered behind a lit chip.
        if (myPos) return;
        setNearKm(null);
        setLocError(t(err.code === err.PERMISSION_DENIED ? 'nearMePermission' : 'nearMeNoFix'));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 },
    );
  }

  const regionChipLabel = nearKm !== null
    ? (myPos === null ? t('locating') : `≤ ${nearKm} km`)
    : regionFilter.length === 0 ? t('all')
    : regionFilter.length === 1 ? tr(REGIONS.find((r) => r.id === regionFilter[0])?.key ?? '')
    : t('regionsCount', { count: regionFilter.length });

  // Brevets per region for the loaded season (shown in the menu).
  const regionCounts: Record<string, number> = {};
  if (regionMenuOpen && regionGeo) {
    for (const b of brevets) {
      const r = regionForCoords(b.startCoords, regionGeo);
      if (r) regionCounts[r] = (regionCounts[r] ?? 0) + 1;
    }
  }

  const regionActive = regionFilter.length > 0 || nearKm !== null;
  const activeFilterCount = [filter, difficultyFilter, monthFilter, certFilter].filter((v) => v !== null).length
    + (regionActive ? 1 : 0);
  // A picked region can't be matched until the boundaries arrive.
  const waitingForRegions = regionFilter.length > 0 && !regionGeo;

  const hasCoOrg = (b: Brevet) =>
    b.coOrganizerId && b.coOrganizerId !== '' && b.coOrganizerId !== '0';

  const enabled = usePageEnabled('brevets');
  if (enabled === null) return pageSpinner;
  if (enabled === false) return <ComingSoon label="Brevets" />;

  const star = { canStar, isStarred: isInterested, onToggleStar: toggleFavorite };
  // Controls select/filter → 8px corners; status labels stay pills (app convention).
  const chip = (on: boolean) =>
    `px-3 py-2 rounded-lg text-xs font-bold transition-colors border ${
      on ? 'bg-cyan-500 text-black border-transparent'
         : 'bg-white/5 text-white/60 hover:text-white border-white/10'}`;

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
        <div className="flex flex-col gap-4 mb-6">

          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
            <input
              type="text"
              placeholder={t('searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-white/5 border border-white/10 text-white
                placeholder-white/30 rounded-lg px-4 py-3 text-sm
                focus:outline-none focus:border-cyan-500/50"
            />
            <div className="flex gap-3">
              <select
                value={yearFilter ?? ''}
                onChange={(e) => { setYearFilter(parseInt(e.target.value) || null); setCalWeek(null); }}
                className="flex-1 sm:flex-none bg-white/5 border border-white/10 text-white rounded-lg
                  px-4 py-3 text-sm focus:outline-none focus:border-cyan-500/50"
                style={{ colorScheme: 'dark' }}
              >
                <option value="" style={{ background: '#0A1628', color: '#fff' }}>{t('yearAll')}</option>
                {yearOptions.map((y) => (
                  <option key={y} value={y} style={{ background: '#0A1628', color: '#fff' }}>{y}</option>
                ))}
              </select>
              {/* Mobile: the filter rows fold away behind this button */}
              <button
                type="button"
                onClick={() => setFiltersOpen((o) => !o)}
                aria-expanded={filtersOpen}
                className={`sm:hidden flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-bold border transition-colors ${
                  filtersOpen || activeFilterCount > 0
                    ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300'
                    : 'bg-white/5 border-white/10 text-white/70'}`}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M3 5h18M6 12h12M10 19h4" />
                </svg>
                {t('filtersButton')}
                {activeFilterCount > 0 && (
                  <span className="min-w-5 h-5 px-1.5 rounded-full bg-cyan-500 text-black text-[11px] leading-5 text-center">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className={`${filtersOpen ? 'flex' : 'hidden'} sm:flex flex-col gap-4`}>

          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-white/30 text-xs w-16">{t('distanceLabel')}</span>
            {[null, ...DIST_VALUES].map((d) => (
              <button key={d ?? 'all'} onClick={() => setFilter(d)} className={chip(filter === d)}>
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
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors border ${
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

          {/* Region / «Κοντά μου» — by start point, like the app's chip */}
          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-white/30 text-xs w-16">{t('regionLabel')}</span>
            <div ref={regionMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setRegionMenuOpen((o) => !o)}
                aria-haspopup="dialog"
                aria-expanded={regionMenuOpen}
                className={`flex items-center gap-1 pl-3 pr-2 py-2 rounded-lg text-xs font-bold border transition-colors ${
                  nearKm !== null ? 'bg-orange-400 text-black border-transparent'
                  : regionFilter.length > 0 ? 'bg-cyan-500 text-black border-transparent'
                  : 'bg-white/5 text-white/60 hover:text-white border-white/10'}`}
              >
                {regionChipLabel}
                <span aria-hidden className="text-[10px]">▾</span>
              </button>
              {regionMenuOpen && (
                <div
                  role="dialog"
                  aria-label={t('regionLabel')}
                  className="absolute left-0 top-full mt-1 z-30 w-[340px] max-w-[calc(100vw-3rem)] rounded-lg border
                    border-white/10 bg-[#0D2846] shadow-xl shadow-black/40 p-3"
                >
                  <p className="text-[11px] text-white/50 mb-2">{t('regionSubtitle', { year: yearFilter ?? t('yearAll') })}</p>
                  <p className="text-xs text-white/70 mb-1.5">{t('nearMe')}</p>
                  <div className="grid grid-cols-4 gap-1.5 mb-3">
                    {NEAR_KM.map((km) => (
                      <button
                        key={km}
                        type="button"
                        aria-pressed={nearKm === km}
                        onClick={() => pickNear(km)}
                        className={`py-2 rounded-lg text-xs font-bold border transition-colors ${
                          nearKm === km ? 'bg-orange-400 text-black border-transparent'
                          : 'bg-white/5 text-orange-300/80 hover:text-orange-200 border-white/10'}`}
                      >
                        {km} km
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-white/70 mb-1.5">{t('regionsHeading')}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {REGIONS.map((r) => {
                      const on = regionFilter.includes(r.id);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleRegion(r.id)}
                          className={`px-2 py-2 rounded-lg text-xs text-left border transition-colors ${
                            on ? 'bg-cyan-500 text-black font-bold border-transparent'
                            : 'bg-white/5 text-white/70 hover:text-white border-white/10'}`}
                        >
                          {tr(r.key)}
                          <span className={on ? 'text-black/60' : 'text-white/35'}>
                            {' · '}{regionGeo ? (regionCounts[r.id] ?? 0) : '…'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {regionActive && (
                    <button
                      type="button"
                      onClick={() => { setRegionFilter([]); setNearKm(null); }}
                      className="mt-3 text-xs text-white/50 hover:text-white underline underline-offset-2"
                    >
                      {t('regionClear')}
                    </button>
                  )}
                </div>
              )}
            </div>
            {locError && <span className="text-xs text-orange-300">{locError}</span>}
          </div>

          {/* Month + «Έως» — the calendar picks its own month, so they rest dimmed there */}
          <div
            className={`flex gap-2 flex-wrap items-center transition-opacity ${isCalendar ? 'opacity-35 pointer-events-none' : ''}`}
            aria-disabled={isCalendar}
          >
            <span className="text-white/30 text-xs w-16">{t('monthLabel')}</span>
            <div ref={nextMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setNextMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={nextMenuOpen}
                className={`flex items-center gap-1 pl-3 pr-2 py-2 rounded-lg text-xs border transition-colors ${
                  monthFilter === MONTH_NEXT
                    ? 'font-bold text-white border-red-400'
                    : 'bg-white/5 text-white/60 hover:text-white border-white/10'}`}
                style={monthFilter === MONTH_NEXT ? { background: 'rgba(253,42,0,0.79)' } : undefined}
              >
                {t('nextChip', { days: nextDays })}
                <span aria-hidden className="text-[10px]">▾</span>
              </button>
              {nextMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1 z-30 min-w-[210px] rounded-lg border border-white/10
                    bg-[#0D2846] shadow-xl shadow-black/40 py-1"
                >
                  <p className="px-3 py-1.5 text-[11px] text-white/50">{t('nextRunningNote')}</p>
                  {NEXT_WINDOWS.map((d) => {
                    const on = monthFilter === MONTH_NEXT && nextDaysPref === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        role="menuitemradio"
                        aria-checked={on}
                        onClick={() => pickNextDays(d)}
                        className={`w-full text-left px-3 py-2 text-sm hover:bg-white/5 ${on ? 'text-cyan-300 font-bold' : 'text-white/80'}`}
                      >
                        {t('nextDaysOption', { days: d })}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {[
              { value: null, label: t('monthAll') },
              ...t.raw('months').map((label: string, i: number) => ({ value: i + 1, label })),
            ].map((m) => (
              <button
                key={m.label}
                onClick={() => { setMonthFilter(m.value); setCalMonth(null); }}
                className={chip(monthFilter === m.value)}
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
                  className={`flex-shrink-0 ${chip(certFilter === null)}`}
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
                      aria-pressed={isSelected}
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
        </div>

        {/* ── COUNT + VIEW SWITCH ── */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <p className="text-white/50 text-sm">
            {!loading && !waitingForRegions && t('brevetsCountFiltered', {
              filtered: isCalendar ? calMonthCount : filtered.length,
              total: brevets.length,
            })}
          </p>
          <ViewSwitch
            value={view}
            onChange={(v) => {
              // The calendar always shows one season.
              if (v === 'calendar' && yearFilter === null) setYearFilter(nowYear);
              setView(v);
            }}
          />
        </div>

        {/* ── CONTENT ── */}
        {loading || waitingForRegions ? (
          <div className="flex items-center justify-center py-24">
            <div className="text-center">
              <div className="w-8 h-8 border-2 border-cyan-500
                border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <p className="text-white/50 text-sm">{t('loadingText')}</p>
            </div>
          </div>
        ) : isCalendar ? (
          <BrevetCalendar
            season={calSeason}
            year={calYear}
            month={calMonthShown}
            selectedWeek={calWeek}
            onSelectWeek={setCalWeek}
            onShift={shiftCalMonth}
            canPrev={canCalPrev}
            canNext={canCalNext}
            locale={dateLocale}
            {...star}
          />
        ) : filtered.length === 0 ? (
          <div className="text-center py-24">
            <p className="text-white/30 text-lg">{t('noneFound')}</p>
          </div>
        ) : view === 'compact' ? (
          <CompactBrevetList brevets={filtered} locale={dateLocale} {...star} />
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
