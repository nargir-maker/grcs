'use client';

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { getPublicMembers } from '@/app/lib/publicMembersCache';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import { useTranslations } from 'next-intl';
import FilterPill, { optionRow, useOutsideClose } from '@/app/components/FilterPill';
import { distanceBucket } from '@/app/lib/brevetSchedule';

// Distance options = the /brevets list's bands (nominalDistanceBands in the app):
// everything under 189 km is one «< 190 km» option, a 205 or 360 counts with
// the 200 / 300 below it, and so on.
const DIST_KEYS = ['<200', '200', '300', '400', '600', '1000', '1000+'] as const;
const DIST_RANGE: Record<string, string> = {
  '200': '189–288', '300': '289–388', '400': '389–588', '600': '589–988', '1000': '989–1025',
};
const distKey = (d: number) => distanceBucket(d);
const distDot = (k: string) => distColor(k === '<200' ? 150 : k === '1000+' ? 1200 : Number(k));

type HistoryMenu = 'year' | 'dist' | 'org';

interface BrevetEvent {
  key: string;
  name: string;
  date: string;
  organizer: string;
  organizerId: string;
  distance: number;
  year: string;
  har: string;
  acp: string;
  parsedDate: Date;
  participants: Participant[];
}

// A rider with a public profile, for the member-number search.
interface Rider {
  id: number;
  displayName: string;
  lepoteId: string;
  harId: string;
  keys: Set<string>; // BrevetEvent.key of every brevet in their history
}

const hasId = (id: string) => id !== '' && id !== '0';
const MAX_RIDER_HITS = 8;

interface Participant {
  displayName: string;
  lepoteId: string;
  harId: string;
  rideTime: string;
}

function distColor(d: number): string {
  if (d <= 200)  return '#EFC405';
  if (d <= 300)  return '#16a34a';
  if (d <= 400)  return '#7e22ce';
  if (d <= 600)  return '#EA6003';
  if (d <= 1000) return '#374151';
  if (d <= 1200) return '#DC2626';
  return '#ec4899';
}

function parseDate(dt: string): Date {
  try {
    const mm: Record<string, number> = {
      'ιαν': 1, 'φεβ': 2, 'μαρ': 3, 'απρ': 4,
      'μαΐ': 5, 'μαϊ': 5, 'μαι': 5, 'μάι': 5, 'μάϊ': 5,
      'ιουν': 6, 'ιουλ': 7, 'αυγ': 8, 'σεπ': 9,
      'οκτ': 10, 'νοε': 11, 'δεκ': 12,
    };
    let s = dt.toLowerCase().trim();
    for (const [k, v] of Object.entries(mm)) s = s.replaceAll(k, ` ${v} `);
    const parts = s.replace(/[^0-9]/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 3) {
      let y = parseInt(parts[2]);
      if (y < 100) y += 2000;
      return new Date(y, parseInt(parts[1]) - 1, parseInt(parts[0]));
    }
  } catch {}
  return new Date(1900, 0, 1);
}

function buildEvents(
  docs: any[], clubNameToId: Record<string, string>, clubIdToName: Record<string, string>,
): { events: BrevetEvent[]; riders: Rider[] } {
  const map = new Map<string, BrevetEvent>();
  const riders: Rider[] = [];

  for (const raw of docs) {
    const firstName = raw.name_el ?? '';
    const lastName  = raw.surname_el ?? '';
    const lepoteId  = raw.reg_lepote?.id?.toString() ?? '';
    const harId     = raw.reg_har?.id?.toString()    ?? '';
    const display   = `${firstName}${lastName ? ' ' + lastName[0] + '.' : ''}`.trim() || '—';

    let hist: Record<string, any> = {};
    try {
      const h = raw.stats?.history_raw;
      if (h) { const p = JSON.parse(h); hist = p.history ?? p; }
    } catch { continue; }

    const keys = new Set<string>();
    for (const [yearStr, yd] of Object.entries(hist)) {
      for (const ev of ((yd as any).events ?? [])) {
        const name = (ev.n ?? '').trim();
        const date = (ev.dt ?? '').trim();
        if (!name || !date) continue;

        const key = `${name}||${date}`;
        keys.add(key);
        if (!map.has(key)) {
          // Some events carry the club id instead of its name (as the app does,
          // resolve it through `clubs`).
          const rawOg = String(ev.og ?? '').trim();
          const byId  = /^\d+$/.test(rawOg) && clubIdToName[rawOg] ? rawOg : '';
          const orgId = byId || (clubNameToId[rawOg] ?? clubNameToId[rawOg.slice(0, 22)] ?? '');
          // One name per club, so the organizer filter has no duplicates.
          const org   = clubIdToName[orgId] || rawOg;
          map.set(key, {
            key, name, date,
            organizer: org,
            organizerId: orgId,
            distance: Number(ev.d) || 0,
            year: yearStr,
            har: ev.har ?? '',
            acp: ev.acp ?? '',
            parsedDate: parseDate(date),
            participants: [],
          });
        }
        map.get(key)!.participants.push({ displayName: display, lepoteId, harId, rideTime: ev.rt ?? '' });
      }
    }
    if (keys.size && (hasId(lepoteId) || hasId(harId))) {
      riders.push({ id: riders.length, displayName: display, lepoteId, harId, keys });
    }
  }

  return {
    events: Array.from(map.values()).sort((a, b) => b.parsedDate.getTime() - a.parsedDate.getTime()),
    riders,
  };
}

function CertBadge({ har, acp }: { har: string; acp: string }) {
  const isH = !!(har && har !== '' && har !== 'AUR0');
  const isA = !!(acp && acp !== '');
  if (isH) return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">H.A.R.</span>;
  if (isA) return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">A.C.P.</span>;
  return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/[0.08] text-white/35 border border-white/10">Brevet</span>;
}

export default function HistoryPage() {
  const enabled = usePageEnabled('history');
  const t = useTranslations('history');

  const [events, setEvents]         = useState<BrevetEvent[]>([]);
  const [riders, setRiders]         = useState<Rider[]>([]);
  const [rider, setRider]           = useState<Rider | null>(null);
  const [loading, setLoading]       = useState(true);
  const [selected, setSelected]     = useState<BrevetEvent | null>(null);
  const [detailVis, setDetailVis]   = useState(false);
  const [search, setSearch]         = useState('');
  const [yearFilter, setYearFilter] = useState<string | null>(null);
  const [orgFilter, setOrgFilter]   = useState<string | null>(null);
  const [distFilter, setDistFilter] = useState<string | null>(null);
  const [openMenu, setOpenMenu]     = useState<HistoryMenu | null>(null);
  const [sortAsc, setSortAsc]       = useState(false);
  const [partSort, setPartSort]     = useState<'name' | 'time'>('name');
  const [partAsc, setPartAsc]       = useState(true);

  const filterBarRef = useRef<HTMLDivElement>(null);
  const distLabel = (k: string) => (k === '<200' ? t('under190Short') : k === '1000+' ? '1000+ km' : `${k} km`);
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const toggleMenu = (m: HistoryMenu) => setOpenMenu(cur => (cur === m ? null : m));
  useOutsideClose(filterBarRef, openMenu !== null, closeMenu);

  const selRef = useRef<BrevetEvent | null>(null);
  useEffect(() => { selRef.current = selected; }, [selected]);

  useEffect(() => {
    Promise.all([getPublicMembers(), getDocs(collection(db, 'clubs'))])
      .then(([docs, snap]) => {
        const nm: Record<string, string> = {};
        const idName: Record<string, string> = {};
        snap.docs.forEach(d => {
          const x = d.data();
          const short = String(x.CLUB_NAME_SHORT_GR || x.CLUB_NAME_SHORT_EN || '').trim();
          if (short) idName[d.id] = short;
          [x.CLUB_NAME_SHORT_EN, x.CLUB_NAME_SHORT_GR].filter(Boolean).forEach((n: string) => {
            const t = n.trim();
            nm[t] = d.id;
            if (t.length > 22) nm[t.slice(0, 22)] = d.id;
          });
        });
        const built = buildEvents(docs, nm, idName);
        setEvents(built.events);
        setRiders(built.riders);
        setLoading(false);
      })
      .catch(e => { console.error(e); setLoading(false); });
  }, []);

  // Options with how many brevets each holds.
  const years = useMemo(() => {
    const m = new Map<string, number>();
    events.forEach(e => m.set(e.year, (m.get(e.year) ?? 0) + 1));
    return Array.from(m).sort((a, b) => b[0].localeCompare(a[0]));
  }, [events]);

  const orgs = useMemo(() => {
    const m = new Map<string, { count: number; id: string }>();
    events.forEach(e => {
      if (!e.organizer) return;
      const cur = m.get(e.organizer);
      if (cur) { cur.count++; if (!cur.id) cur.id = e.organizerId; }
      else m.set(e.organizer, { count: 1, id: e.organizerId });
    });
    return Array.from(m).sort((a, b) => a[0].localeCompare(b[0], 'el'));
  }, [events]);

  const distances = useMemo(() => {
    const m = new Map<string, number>();
    events.forEach(e => { if (e.distance) { const k = distKey(e.distance); m.set(k, (m.get(k) ?? 0) + 1); } });
    return DIST_KEYS.filter(k => m.has(k)).map(k => [k, m.get(k)!] as const);
  }, [events]);

  // Digits in the search = a ΛΕ.ΠΟ.Τ.Ε. or H.A.R. member number (as in the app):
  // exact matches first, then numbers that start with what was typed.
  // Typing a number with a rider already picked offers riders again (to switch).
  const riderQuery = /^\d+$/.test(search.trim()) ? search.trim() : '';
  const riderHits = useMemo(() => {
    if (!riderQuery) return [];
    const exact = riders.filter(r => r.lepoteId === riderQuery || r.harId === riderQuery);
    const startNum = (r: Rider) => Math.min(...[r.lepoteId, r.harId]
      .filter(id => hasId(id) && id.startsWith(riderQuery)).map(Number));
    const prefix = riders
      .filter(r => !exact.includes(r)
        && ((hasId(r.lepoteId) && r.lepoteId.startsWith(riderQuery)) || (hasId(r.harId) && r.harId.startsWith(riderQuery))))
      .sort((a, b) => startNum(a) - startNum(b));
    return [...exact, ...prefix];
  }, [riders, riderQuery]);

  const pickRider = (r: Rider | null) => {
    setRider(r);
    if (r) setSearch('');
  };

  const filtered = useMemo(() => {
    let list = events;
    if (rider) list = list.filter(e => rider.keys.has(e.key));
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(e => e.name.toLowerCase().includes(q) || e.organizer.toLowerCase().includes(q));
    }
    if (yearFilter !== null) list = list.filter(e => e.year === yearFilter);
    if (orgFilter !== null)  list = list.filter(e => e.organizer === orgFilter);
    if (distFilter !== null) list = list.filter(e => distKey(e.distance) === distFilter);
    return sortAsc ? [...list].reverse() : list;
  }, [events, rider, search, yearFilter, orgFilter, distFilter, sortAsc]);

  const sortedParticipants = useMemo(() => {
    if (!selected) return [];
    return [...selected.participants].sort((a, b) => {
      if (partSort === 'name') {
        const c = a.displayName.localeCompare(b.displayName, 'el');
        return partAsc ? c : -c;
      }
      const ta = a.rideTime || '99:99:99';
      const tb = b.rideTime || '99:99:99';
      return partAsc ? ta.localeCompare(tb) : tb.localeCompare(ta);
    });
  }, [selected, partSort, partAsc]);

  const openDetail = useCallback((ev: BrevetEvent) => {
    const cur = selRef.current;
    if (cur && cur.key !== ev.key) {
      setDetailVis(false);
      setTimeout(() => {
        setSelected(ev); setPartSort('name'); setPartAsc(true);
        requestAnimationFrame(() => requestAnimationFrame(() => setDetailVis(true)));
      }, 220);
    } else if (!cur) {
      setSelected(ev); setPartSort('name'); setPartAsc(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setDetailVis(true)));
    }
  }, []);

  const closeDetail = useCallback(() => {
    setDetailVis(false);
    setTimeout(() => setSelected(null), 330);
  }, []);

  if (enabled === null) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (enabled === false) return <ComingSoon label={t('comingSoonLabel')} />;

  return (
    <div className="min-h-screen bg-[#0A1628] px-5 py-12">
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-0 select-none">
        <img src="/grc-logo.png" alt="" className="w-[640px] h-[640px] object-contain" style={{ opacity: 0.04 }} />
      </div>

      <div className="max-w-4xl mx-auto relative z-10">

        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-white mb-2">{t('pageHeading')}</h1>
          <p className="text-white/40 text-sm">{t('pageSubhead')}</p>
        </div>

        {/* Search + filters (one row; scrolls sideways on phones, panels open as bottom sheets) */}
        <div ref={filterBarRef} className="mb-5">
          <div className="relative mb-3">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white/30 pointer-events-none">🔍</span>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full bg-white/[0.04] border border-white/10 text-white placeholder-white/25
                rounded-2xl pl-10 pr-10 py-3.5 text-sm focus:outline-none focus:border-cyan-500/40 transition-colors"
            />
            {search && (
              <button onClick={() => setSearch('')} aria-label="✕"
                className="absolute right-4 top-1/2 -translate-y-1/2 text-white/30 hover:text-white transition-colors text-xl leading-none">
                ×
              </button>
            )}
          </div>

          {riderQuery && !loading && (
            <div className="mb-3 rounded-2xl border border-white/10 bg-white/[0.03] p-2">
              {riderHits.length === 0 ? (
                <p className="px-3 py-2 text-xs text-white/40">{t('noRiderNumber', { number: riderQuery })}</p>
              ) : (
                <>
                  <p className="px-3 pt-1 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-cyan-400">{t('ridersHead')}</p>
                  {riderHits.slice(0, MAX_RIDER_HITS).map(r => (
                    <button key={r.id} type="button" onClick={() => pickRider(r)}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-white/5 transition-colors">
                      <span className="text-white/50">👤</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-white">{r.displayName}</span>
                        <span className="block text-[11px] text-white/45">
                          {[hasId(r.lepoteId) && `ΛΕ.ΠΟ.Τ.Ε. ${r.lepoteId}`, hasId(r.harId) && `H.A.R. ${r.harId}`].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="text-[11px] text-white/45 tabular-nums">{t('riderBrevets', { count: r.keys.size })}</span>
                      <span className="text-white/30">›</span>
                    </button>
                  ))}
                  {riderHits.length > MAX_RIDER_HITS && (
                    <p className="px-3 pt-1 text-[11px] text-white/35">{t('ridersMore', { count: riderHits.length - MAX_RIDER_HITS })}</p>
                  )}
                </>
              )}
            </div>
          )}

          {!loading && (
            <div className="flex items-center gap-2 overflow-x-auto sm:overflow-visible sm:flex-wrap
              -mx-5 px-5 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">

              {rider && (
                <div className="flex items-center gap-2 h-11 pl-3 pr-1 rounded-lg border border-cyan-400/60 bg-cyan-500/15 whitespace-nowrap flex-shrink-0">
                  <span className="text-sm font-bold text-white">👤 {rider.displayName}</span>
                  <span className="text-[11px] text-white/60 tabular-nums">{t('riderBrevets', { count: rider.keys.size })}</span>
                  <button type="button" onClick={() => pickRider(null)} title={t('removeRider')} aria-label={t('removeRider')}
                    className="px-2 text-white/60 hover:text-white text-base leading-none">✕</button>
                </div>
              )}

              {/* Year */}
              <FilterPill
                label={<>📅 {yearFilter ?? t('allYears')}</>}
                title={t('yearLabel')}
                active={yearFilter !== null}
                open={openMenu === 'year'}
                onToggle={() => toggleMenu('year')}
                onClose={closeMenu}
                panelWidth={220}
              >
                <div className="flex flex-col gap-0.5 sm:max-h-80 sm:overflow-y-auto">
                  <button type="button" className={optionRow(yearFilter === null)}
                    onClick={() => { setYearFilter(null); closeMenu(); }}>
                    <span className="flex-1">{t('allYears')}</span>
                    <span className="text-xs text-white/35 tabular-nums">{events.length}</span>
                  </button>
                  {years.map(([y, n]) => (
                    <button key={y} type="button" className={optionRow(yearFilter === y)}
                      onClick={() => { setYearFilter(y); closeMenu(); }}>
                      <span className="flex-1 tabular-nums">{y}</span>
                      <span className="text-xs text-white/35 tabular-nums">{n}</span>
                    </button>
                  ))}
                </div>
              </FilterPill>

              {/* Distance — everything under 190 km is one option */}
              <FilterPill
                label={<>📏 {distFilter === null ? t('allDistances') : distLabel(distFilter)}</>}
                title={t('distanceLabel')}
                active={distFilter !== null}
                open={openMenu === 'dist'}
                onToggle={() => toggleMenu('dist')}
                onClose={closeMenu}
                panelWidth={300}
              >
                <button type="button" className={`${optionRow(distFilter === null)} mb-1`}
                  onClick={() => { setDistFilter(null); closeMenu(); }}>
                  <span className="flex-1">{t('allDistances')}</span>
                  <span className="text-xs text-white/35 tabular-nums">{events.length}</span>
                </button>
                <div className="flex flex-col gap-0.5">
                  {distances.map(([k, n]) => (
                    <button key={k} type="button" className={optionRow(distFilter === k)}
                      onClick={() => { setDistFilter(k); closeMenu(); }}>
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: distDot(k) }} />
                      <span className="flex-1">
                        {k === '<200' ? t('under190') : k === '1000+' ? t('over1000') : `${k} km`}
                        {(k === '<200' || DIST_RANGE[k]) && (
                          <span className="block text-[11px] font-normal text-white/40">
                            {k === '<200' ? t('under190Hint') : t('rangeHint', { range: DIST_RANGE[k] })}
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-white/35 tabular-nums">{n}</span>
                    </button>
                  ))}
                </div>
              </FilterPill>

              {/* Organizer */}
              <FilterPill
                label={<span className="max-w-[11rem] truncate">🏁 {orgFilter ?? t('allOrganizers')}</span>}
                title={t('organizerLabel')}
                active={orgFilter !== null}
                open={openMenu === 'org'}
                onToggle={() => toggleMenu('org')}
                onClose={closeMenu}
                panelWidth={320}
              >
                <div className="flex flex-col gap-0.5 sm:max-h-96 sm:overflow-y-auto">
                  <button type="button" className={optionRow(orgFilter === null)}
                    onClick={() => { setOrgFilter(null); closeMenu(); }}>
                    <span className="w-6 shrink-0" />
                    <span className="flex-1">{t('allOrganizers')}</span>
                    <span className="text-xs text-white/35 tabular-nums">{events.length}</span>
                  </button>
                  {orgs.map(([o, { count, id }]) => (
                    <button key={o} type="button" className={optionRow(orgFilter === o)}
                      onClick={() => { setOrgFilter(o); closeMenu(); }}>
                      {id
                        ? <img loading="lazy" src={`/logos/${id}.png`} alt="" className="w-6 h-6 object-contain shrink-0"
                            onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} />
                        : <span className="w-6 shrink-0" />}
                      <span className="flex-1 min-w-0 truncate">{o}</span>
                      <span className="text-xs text-white/35 tabular-nums">{count}</span>
                    </button>
                  ))}
                </div>
              </FilterPill>

              {(yearFilter !== null || distFilter !== null || orgFilter !== null || search || rider) && (
                <button type="button" title={t('clearFiltersTitle')}
                  onClick={() => { setYearFilter(null); setDistFilter(null); setOrgFilter(null); setSearch(''); setRider(null); closeMenu(); }}
                  className="h-11 px-3 rounded-lg text-sm font-bold text-white/55 hover:text-white whitespace-nowrap flex-shrink-0">
                  ✕ {t('clearFilters')}
                </button>
              )}
            </div>
          )}
        </div>

        {!loading && (
          <div className="flex items-center justify-between mb-4 gap-3">
            <span className="text-white/45 text-sm tabular-nums">{t('brevetCount', { count: filtered.length })}</span>
            <button onClick={() => setSortAsc(s => !s)}
              className="text-xs font-semibold text-white/45 hover:text-white
                bg-white/[0.05] border border-white/10 px-3 py-1.5 rounded-full transition-colors">
              {sortAsc ? t('sortOldest') : t('sortNewest')}
            </button>
          </div>
        )}

        {/* Content */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-white/30 text-sm">{t('loadingHistory')}</p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-white/25 text-center py-16 text-sm">{t('noResults')}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {filtered.map(ev => {
              const isSel = selected?.key === ev.key;
              const col   = distColor(ev.distance);
              return (
                <div key={ev.key}>
                  {/* Event card */}
                  <button
                    onClick={() => isSel ? closeDetail() : openDetail(ev)}
                    className="w-full flex items-center gap-4 px-5 py-4 rounded-2xl border text-left transition-all duration-200 group"
                    style={{
                      backgroundColor: isSel ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.025)',
                      borderColor: isSel ? `${col}55` : 'rgba(255,255,255,0.08)',
                      boxShadow: isSel ? `0 0 28px ${col}18` : 'none',
                    }}>

                    {/* Distance circle */}
                    <div className="w-12 h-12 rounded-full flex items-center justify-center shrink-0 font-bold text-[11px] leading-none"
                      style={{ backgroundColor: col, color: ev.distance <= 200 ? '#000' : '#fff' }}>
                      {ev.distance}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-semibold text-sm truncate">{ev.name}</p>
                      <p className="text-white/40 text-xs mt-0.5 truncate">
                        {ev.date}{ev.organizer ? ` · ${ev.organizer}` : ''}
                      </p>
                    </div>

                    {/* Right */}
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="hidden sm:flex flex-col items-end gap-1">
                        <CertBadge har={ev.har} acp={ev.acp} />
                        <span className="text-white/25 text-[10px]">{t('ridersCount', { count: ev.participants.length })}</span>
                      </div>
                      {ev.organizerId
                        ? <img loading="lazy" src={`/logos/${ev.organizerId}.png`} alt="" className="w-7 h-7 object-contain"
                            style={{ opacity: isSel ? 1 : 0.5 }}
                            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                        : <div className="w-7" />}
                      <span className="text-white/25 text-sm">{isSel ? '▲' : '▼'}</span>
                    </div>
                  </button>

                  {/* Inline detail panel */}
                  {isSel && (
                    <div className="mt-1.5 rounded-2xl border border-white/10 overflow-hidden"
                      style={{
                        opacity: detailVis ? 1 : 0,
                        transform: detailVis ? 'translateY(0)' : 'translateY(10px)',
                        transition: 'opacity 0.28s ease, transform 0.28s ease',
                      }}>

                      {/* Header */}
                      <div className="bg-white/[0.035] border-b border-white/10 px-6 py-6 text-center">
                        {ev.organizerId && (
                          <div className="flex justify-center mb-4">
                            <img loading="lazy" src={`/logos/${ev.organizerId}.png`} alt={ev.organizer}
                              className="h-14 object-contain"
                              onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                          </div>
                        )}
                        <div className="flex items-center justify-center gap-2 mb-3 flex-wrap">
                          <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-[11px]"
                            style={{ backgroundColor: col, color: ev.distance <= 200 ? '#000' : '#fff' }}>
                            {ev.distance}
                          </div>
                          <CertBadge har={ev.har} acp={ev.acp} />
                          {ev.har && ev.har !== '' && ev.har !== 'AUR0' && (
                            <span className="text-white/30 text-[10px] font-mono">{ev.har}</span>
                          )}
                          {ev.acp && ev.acp !== '' && (
                            <span className="text-white/30 text-[10px] font-mono">{ev.acp}</span>
                          )}
                        </div>
                        <p className="text-white font-bold text-sm sm:text-base uppercase tracking-wide">{ev.name}</p>
                        <p className="text-amber-400/80 text-sm mt-2">📅 {ev.date}</p>
                        {ev.organizer && <p className="text-white/30 text-xs mt-1">{ev.organizer}</p>}
                      </div>

                      {/* Participant controls */}
                      <div className="flex items-center justify-between px-5 py-3 bg-[#0A1628] border-b border-white/[0.06]">
                        <button
                          onClick={() => { if (partSort === 'name') setPartAsc(a => !a); else { setPartSort('name'); setPartAsc(true); } }}
                          className={`text-xs font-bold px-3 py-1.5 rounded-full transition-all
                            ${partSort === 'name' ? 'bg-white/10 text-white' : 'text-white/35 hover:text-white'}`}>
                          {partSort === 'name' ? (partAsc ? '↑' : '↓') : '⇅'} {t('participantsCount', { count: sortedParticipants.length })}
                        </button>
                        <button
                          onClick={() => { if (partSort === 'time') setPartAsc(a => !a); else { setPartSort('time'); setPartAsc(true); } }}
                          className={`text-xs font-bold px-3 py-1.5 rounded-full transition-all
                            ${partSort === 'time' ? 'bg-white/10 text-white' : 'text-white/35 hover:text-white'}`}>
                          {partSort === 'time' ? (partAsc ? '↑' : '↓') : '⇅'} {t('timeLabel')}
                        </button>
                      </div>

                      {/* Participants list */}
                      <div className="bg-[#0A1628] divide-y divide-white/[0.05] max-h-80 overflow-y-auto">
                        {sortedParticipants.map((p, i) => {
                          const isHarEv = !!(ev.har && ev.har !== '' && ev.har !== 'AUR0');
                          const amLabel = isHarEv
                            ? (p.harId    ? `H.A.R. ${p.harId}`       : '')
                            : (p.lepoteId ? `ΛΕ.ΠΟ.Τ.Ε. ${p.lepoteId}` : '');
                          const hasTime = !!(p.rideTime && p.rideTime.trim() && p.rideTime !== '99:99:99');
                          return (
                            <div key={i} className="flex items-center justify-between px-5 py-3 gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="text-white/20 text-xs tabular-nums w-5 text-right shrink-0">{i + 1}</span>
                                <div className="min-w-0">
                                  <p className="text-white text-sm font-medium">{p.displayName}</p>
                                  {amLabel && <p className="text-white/30 text-[10px] mt-0.5">{amLabel}</p>}
                                </div>
                              </div>
                              {hasTime && (
                                <div className="flex items-center gap-1.5 bg-white/[0.05] border border-white/10 rounded-lg px-3 py-1.5 shrink-0">
                                  <span className="text-white/30 text-[10px]">⏱</span>
                                  <span className="text-cyan-400 text-xs font-mono font-bold">{p.rideTime}</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

      </div>
    </div>
  );
}
