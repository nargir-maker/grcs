'use client';

// app/results/page.tsx — Κοινοτικά Στατιστικά με drill-down

import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations, useLocale } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { getPublicMembers } from '@/app/lib/publicMembersCache';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import {
  BarChart, Bar, AreaChart, Area, LineChart, Line,
  PieChart, Pie, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
} from 'recharts';
import { brevetTypeLabel } from '@/app/lib/brevetType';
import { clubNamesFrom, organizerResolver, type Organizer } from '@/app/lib/organizerName';

// ── Types ─────────────────────────────────────────────────────────
type TFunc = ReturnType<typeof useTranslations>;

interface RawEvent { d: number; t: string; as: number; acp: string; har: string; og: string; eid: string; }

interface YearStats { year: number; completions: number; km: number; ascent: number; activeRiders: number; srEarners: number; }

interface CommunityStats {
  allTime: { totalKm: number; totalAscent: number; totalCompletions: number; uniqueRiders: number; };
  byYear: YearStats[];
  distanceDistribution: { name: string; value: number }[];
  certDistribution:     { name: string; value: number }[];
  typeDistribution:     { name: string; value: number }[];
  byOrganizer:          { name: string; value: number }[];
  yearDetail: Record<number, { byDistance: { name: string; value: number }[]; byOrganizer: { name: string; value: number }[]; }>;
  distTrend: Record<string, { year: number; value: number }[]>;
  certTrend: Record<string, { year: number; value: number }[]>;
  typeTrend: Record<string, { year: number; value: number }[]>;
  orgTrend:  Record<string, { year: number; value: number }[]>;
  orgIdMap:  Record<string, string>;
}

type ClubId = 'ALL' | 'ACP' | 'HAR';

const hasAcp = (e: RawEvent) => !!(e.acp && e.acp !== '');
const hasHar = (e: RawEvent) => !!(e.har && e.har !== '' && e.har !== 'AUR0');

type DrillDown =
  | { type: 'year'; year: number }
  | { type: 'distance'; dist: string }
  | { type: 'cert'; cert: string }
  | { type: 'btype'; btype: string }
  | { type: 'organizer'; org: string };

// ── Colors ────────────────────────────────────────────────────────
const C = { cyan: '#06b6d4', blue: '#3b82f6', purple: '#a855f7', amber: '#f59e0b', green: '#10b981', rose: '#f43f5e', orange: '#f97316', indigo: '#6366f1' };
const PIE_PAL = [C.cyan, C.blue, C.purple, C.amber, C.green, C.rose];

const CHARTS = [
  { id: 'participations', icon: '🚴', color: C.cyan },
  { id: 'km',             icon: '🗺️', color: C.blue },
  { id: 'ascent',         icon: '⛰️', color: C.purple },
  { id: 'riders',         icon: '👥', color: C.green },
  { id: 'distances',      icon: '📏', color: C.amber },
  { id: 'cert',           icon: '🏅', color: C.orange },
  { id: 'types',          icon: '🏷️', color: C.indigo },
  { id: 'organizers',     icon: '🏛️', color: C.amber },
  { id: 'sr',             icon: '⭐', color: C.rose },
] as const;

type ChartId = typeof CHARTS[number]['id'];

function chartInfo(id: ChartId, t: TFunc): { label: string; title: string } {
  switch (id) {
    case 'participations': return { label: t('chartParticipationsLabel'), title: t('chartParticipationsTitle') };
    case 'km':             return { label: t('chartKmLabel'),             title: t('chartKmTitle') };
    case 'ascent':          return { label: t('chartAscentLabel'),         title: t('chartAscentTitle') };
    case 'riders':          return { label: t('chartRidersLabel'),         title: t('chartRidersTitle') };
    case 'distances':       return { label: t('chartDistancesLabel'),      title: t('chartDistancesTitle') };
    case 'cert':            return { label: t('chartCertLabel'),           title: t('chartCertTitle') };
    case 'types':           return { label: t('chartTypesLabel'),          title: t('chartTypesTitle') };
    case 'organizers':      return { label: t('chartOrganizersLabel'),     title: t('chartOrganizersTitle') };
    case 'sr':              return { label: t('chartSrLabel'),             title: t('chartSrTitle') };
  }
}

// ── Recharts helpers ──────────────────────────────────────────────
const axisStyle = { fill: 'rgba(255,255,255,0.28)', fontSize: 11 };
const gridStyle  = { stroke: 'rgba(255,255,255,0.06)' };
function fmtLarge(v: number) {
  if (!isFinite(v) || isNaN(v)) return '0';
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000)     return `${(v / 1_000).toFixed(0)}k`;
  return `${v}`;
}

// ── computeStats ──────────────────────────────────────────────────
// club: ACP/HAR keep only brevets certified by that club (same scope rule as
// the Community page and the app); ALL keeps every event.
// resolveOrg: one name per organizer, whether history wrote its name or club id.
function computeStats(docs: any[], t: TFunc, club: ClubId, resolveOrg: (og: unknown) => Organizer | null): CommunityStats {
  const inScope = (e: RawEvent) => club === 'ALL' || (club === 'ACP' ? hasAcp(e) : hasHar(e));
  const yearMemberMap = new Map<number, Map<string, RawEvent[]>>();
  const distMap  = new Map<number, number>();
  const typeMap  = new Map<string, number>();
  const orgMap   = new Map<string, number>();
  let certACP = 0, certHAR = 0, certBoth = 0, uniqueRiders = 0;

  const yearDistMap  = new Map<number, Map<number, number>>();
  const yearOrgMap   = new Map<number, Map<string, number>>();
  const distYearMap  = new Map<number, Map<number, number>>();
  const certYearACP  = new Map<number, number>();
  const certYearHAR  = new Map<number, number>();
  const certYearBoth = new Map<number, number>();
  const typeYearMap  = new Map<string, Map<number, number>>();
  const orgYearMap   = new Map<string, Map<number, number>>();
  const orgIdMap: Record<string, string> = {};

  function incN<K1, K2>(m: Map<K1, Map<K2, number>>, k1: K1, k2: K2) {
    if (!m.has(k1)) m.set(k1, new Map());
    const inner = m.get(k1)!;
    inner.set(k2, (inner.get(k2) ?? 0) + 1);
  }

  for (const raw of docs) {
    const memberId = raw.id as string;
    let history: Record<string, any> = {};
    try { const h = raw.stats?.history_raw; if (h) { const p = JSON.parse(h); history = p.history ?? p; } }
    catch { continue; }
    if (!Object.keys(history).length) continue;

    let hasAny = false;
    for (const [yearStr, yearData] of Object.entries(history)) {
      const allEvents: RawEvent[] = (yearData as any).events ?? [];
      const events = club === 'ALL' ? allEvents : allEvents.filter(inScope);
      if (!events.length) continue;
      const year = parseInt(yearStr);
      if (year < 2000 || year > 2100) continue;

      if (!yearMemberMap.has(year)) yearMemberMap.set(year, new Map());
      const mm = yearMemberMap.get(year)!;
      if (!mm.has(memberId)) mm.set(memberId, []);
      mm.get(memberId)!.push(...events);
      hasAny = true;

      for (const evt of events) {
        const d = Number(evt.d) || 0;
        const o = resolveOrg(evt.og);
        const org = (o?.name || t('otherOrganizer')).slice(0, 22);
        const hasA = hasAcp(evt);
        const hasH = hasHar(evt);
        const type = brevetTypeLabel(evt.t || 'BRM', hasH && !hasA); // HAR-only BRM reads «Brevet»

        if ([200, 300, 400, 600, 1000, 1200].includes(d)) {
          distMap.set(d, (distMap.get(d) ?? 0) + 1);
          incN(yearDistMap, year, d);
          incN(distYearMap, d, year);
        }
        typeMap.set(type, (typeMap.get(type) ?? 0) + 1);
        orgMap.set(org, (orgMap.get(org) ?? 0) + 1);
        if (!orgIdMap[org] && o?.id) orgIdMap[org] = o.id;
        else if (!orgIdMap[org] && evt.eid) {
          const parts = String(evt.eid).split('_');
          if (parts.length >= 4) orgIdMap[org] = parts[parts.length - 1];
        }
        incN(yearOrgMap, year, org);
        incN(typeYearMap, type, year);
        incN(orgYearMap, org, year);

        if (hasA && hasH) { certBoth++; certYearBoth.set(year, (certYearBoth.get(year) ?? 0) + 1); }
        else if (hasA)    { certACP++;  certYearACP .set(year, (certYearACP .get(year) ?? 0) + 1); }
        else if (hasH)    { certHAR++;  certYearHAR .set(year, (certYearHAR .get(year) ?? 0) + 1); }
      }
    }
    if (hasAny) uniqueRiders++;
  }

  function hasSR(events: RawEvent[], field: 'acp' | 'har') {
    const dists = new Set<number>();
    for (const e of events) {
      const ok = field === 'acp' ? hasAcp(e) : hasHar(e);
      const ed = Number(e.d) || 0;
      if (ok && [200, 300, 400, 600].includes(ed)) dists.add(ed);
    }
    return [200, 300, 400, 600].every(d => dists.has(d));
  }

  let totalKm = 0, totalAscent = 0, totalCompletions = 0;
  const byYear: YearStats[] = Array.from(yearMemberMap.entries()).map(([year, mm]) => {
    let km = 0, ascent = 0, completions = 0, srEarners = 0;
    for (const [, evts] of mm) {
      for (const e of evts) { km += Number(e.d) || 0; ascent += Number(e.as) || 0; completions++; }
      // SR stays club-pure: never one club's 200 with another's 300/400/600.
      if ((club !== 'HAR' && hasSR(evts, 'acp')) || (club !== 'ACP' && hasSR(evts, 'har'))) srEarners++;
    }
    totalKm += km; totalAscent += ascent; totalCompletions += completions;
    return { year, completions, km, ascent, activeRiders: mm.size, srEarners };
  }).sort((a, b) => a.year - b.year);

  const allYears = byYear.map(y => y.year);

  const yearDetail: CommunityStats['yearDetail'] = {};
  for (const year of allYears) {
    const yd = yearDistMap.get(year);
    const yo = yearOrgMap.get(year);
    yearDetail[year] = {
      byDistance: yd ? Array.from(yd.entries()).sort(([a],[b]) => a-b).map(([d,v]) => ({ name: `${d}km`, value: v })) : [],
      byOrganizer: yo ? Array.from(yo.entries()).sort(([,a],[,b]) => b-a).slice(0,6).map(([n,v]) => ({ name: n, value: v })) : [],
    };
  }

  function buildTrend(yearMap: Map<number, number>) {
    return allYears.filter(y => yearMap.has(y)).map(y => ({ year: y, value: yearMap.get(y) ?? 0 }));
  }

  const distTrend: CommunityStats['distTrend'] = {};
  for (const [dist, ym] of distYearMap) distTrend[`${dist}km`] = buildTrend(ym);

  const certTrend: CommunityStats['certTrend'] = {
    'ACP':     buildTrend(certYearACP),
    'HAR':     buildTrend(certYearHAR),
    'ACP+HAR': buildTrend(certYearBoth),
  };

  const typeTrend: CommunityStats['typeTrend'] = {};
  for (const [type, ym] of typeYearMap) typeTrend[type] = buildTrend(ym);

  const topOrgs = Array.from(orgMap.entries()).sort(([,a],[,b]) => b-a).slice(0,8).map(([n]) => n);
  const orgTrend: CommunityStats['orgTrend'] = {};
  for (const org of topOrgs) { const ym = orgYearMap.get(org); if (ym) orgTrend[org] = buildTrend(ym); }

  return {
    allTime: { totalKm, totalAscent, totalCompletions, uniqueRiders },
    byYear,
    distanceDistribution: Array.from(distMap.entries()).sort(([a],[b]) => a-b).map(([d,v]) => ({ name: `${d}km`, value: v })),
    certDistribution: [{ name: 'ACP', value: certACP }, { name: 'HAR', value: certHAR }, { name: 'ACP+HAR', value: certBoth }].filter(x => x.value > 0),
    typeDistribution: Array.from(typeMap.entries()).map(([n,v]) => ({ name: n, value: v })).sort((a,b) => b.value-a.value),
    byOrganizer: Array.from(orgMap.entries()).map(([n,v]) => ({ name: n, value: v })).sort((a,b) => b.value-a.value).slice(0,8),
    yearDetail, distTrend, certTrend, typeTrend, orgTrend, orgIdMap,
  };
}

// ── Count-up hook ─────────────────────────────────────────────────
function useCountUp(target: number, duration = 1800, enabled = false) {
  const [value, setValue] = useState(0);
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled || target === 0) return;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      setValue(Math.round((1 - Math.pow(1 - t, 4)) * target));
      if (t < 1) rafRef.current = requestAnimationFrame(tick); else setValue(target);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); };
  }, [target, duration, enabled]);
  // The effect skips a 0 target, so show it directly (e.g. after a club switch).
  return target === 0 ? 0 : value;
}

// ── Components ────────────────────────────────────────────────────
function DarkTooltip({ active, payload, label, fmt }: { active?: boolean; payload?: any[]; label?: string; fmt?: (v: number) => string; }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-[#0d1f3d] border border-white/15 rounded-xl px-4 py-3 shadow-2xl">
      {label && <p className="text-white/50 text-xs mb-2">{label}</p>}
      {payload.map((p: any, i: number) => (
        <p key={i} className="text-sm font-semibold" style={{ color: p.color || p.fill }}>
          {p.name}: {fmt ? fmt(p.value) : (p.value as number)?.toLocaleString('el-GR')}
        </p>
      ))}
    </div>
  );
}

// Reduced HeroStat for tighter layout
function HeroStat({ target, label, suffix = '', color, enabled, dateLocale }: { target: number; label: string; suffix?: string; color: string; enabled: boolean; dateLocale: string; }) {
  const v = useCountUp(target, 1800, enabled);
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex flex-col gap-1">
      <div className="text-xl sm:text-2xl font-bold tabular-nums" style={{ color }}>{v.toLocaleString(dateLocale)}{suffix}</div>
      <div className="text-white/45 text-[10px] sm:text-xs leading-snug">{label}</div>
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="bg-white/[0.04] rounded-xl px-4 py-3">
      <div className="text-base sm:text-lg font-bold" style={{ color }}>{value}</div>
      <div className="text-white/40 text-xs mt-0.5">{label}</div>
    </div>
  );
}

// Μειωμένα κουμπιά φίλτρων
function ChartBtn({ icon, label, color, active, onClick }: { icon: string; label: string; color: string; active: boolean; onClick: () => void; }) {
  return (
    <button onClick={onClick}
      className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl p-2 sm:p-3 border transition-all duration-200 text-center w-full
        ${active ? 'scale-[1.03] text-white' : 'bg-white/5 border-white/10 hover:bg-white/8 hover:border-white/20 text-white/60 hover:text-white'}`}
      style={active ? { backgroundColor: `${color}1a`, borderColor: `${color}55`, boxShadow: `0 0 28px ${color}18` } : {}}>
      <span className="text-xl sm:text-2xl leading-none">{icon}</span>
      <span className="text-[9px] sm:text-[10px] font-semibold leading-tight whitespace-pre-line">{label}</span>
    </button>
  );
}

// ── Chart renderer ────────────────────────────────────────────────
function renderChart(id: ChartId, stats: CommunityStats, openDD: (dd: DrillDown) => void, t: TFunc, dateLocale: string) {
  const tt = (fmt?: (v: number) => string) => (props: any) => <DarkTooltip {...props} fmt={fmt ?? (v => v.toLocaleString(dateLocale))} />;
  const leg = (v: string) => <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>{v}</span>;

  switch (id) {
    case 'participations':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={stats.byYear} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} />
            <Tooltip content={tt()} />
            <Bar dataKey="completions" name={t('seriesCompletions')} fill={C.cyan} radius={[4,4,0,0]}
              style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'year', year: d.year })} />
          </BarChart>
        </ResponsiveContainer>
      );

    case 'km':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={stats.byYear} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
            onClick={(d: any) => { if (d?.activePayload?.[0]) openDD({ type: 'year', year: d.activePayload[0].payload.year }); }}
            style={{ cursor: 'pointer' }}>
            <defs>
              <linearGradient id="gKm" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor={C.blue} stopOpacity={0.45} />
                <stop offset="95%" stopColor={C.blue} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={fmtLarge} />
            <Tooltip content={tt(v => `${v.toLocaleString(dateLocale)} km`)} />
            <Area type="monotone" dataKey="km" name={t('seriesKm')} stroke={C.blue} strokeWidth={2.5} fill="url(#gKm)"
              dot={{ fill: C.blue, r: 4, strokeWidth: 0, cursor: 'pointer' }}
              activeDot={{ r: 7, fill: C.blue }} />
          </AreaChart>
        </ResponsiveContainer>
      );

    case 'ascent':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={stats.byYear} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={fmtLarge} />
            <Tooltip content={tt(v => `${v.toLocaleString(dateLocale)} m`)} />
            <Bar dataKey="ascent" name={t('seriesAscent')} fill={C.purple} radius={[4,4,0,0]}
              style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'year', year: d.year })} />
          </BarChart>
        </ResponsiveContainer>
      );

    case 'riders':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={stats.byYear} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
            onClick={(d: any) => { if (d?.activePayload?.[0]) openDD({ type: 'year', year: d.activePayload[0].payload.year }); }}
            style={{ cursor: 'pointer' }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={tt()} />
            <Line type="monotone" dataKey="activeRiders" name={t('seriesRiders')} stroke={C.green} strokeWidth={3}
              dot={{ fill: C.green, r: 4, strokeWidth: 0, cursor: 'pointer' }}
              activeDot={{ r: 7, fill: C.green }} />
          </LineChart>
        </ResponsiveContainer>
      );

    case 'distances':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <PieChart>
            <Pie data={stats.distanceDistribution} cx="50%" cy="45%" innerRadius={70} outerRadius={110} paddingAngle={3}
              dataKey="value" nameKey="name" style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'distance', dist: d.name })}>
              {stats.distanceDistribution.map((_,i) => <Cell key={i} fill={PIE_PAL[i % PIE_PAL.length]} />)}
            </Pie>
            <Tooltip content={tt()} />
            <Legend formatter={leg} />
          </PieChart>
        </ResponsiveContainer>
      );

    case 'cert':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <PieChart>
            <Pie data={stats.certDistribution} cx="50%" cy="45%" innerRadius={70} outerRadius={110} paddingAngle={3}
              dataKey="value" nameKey="name" style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'cert', cert: d.name })}>
              {stats.certDistribution.map((_,i) => <Cell key={i} fill={PIE_PAL[i % PIE_PAL.length]} />)}
            </Pie>
            <Tooltip content={tt()} />
            <Legend formatter={leg} />
          </PieChart>
        </ResponsiveContainer>
      );

    case 'types':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <PieChart>
            <Pie data={stats.typeDistribution} cx="50%" cy="45%" innerRadius={70} outerRadius={110} paddingAngle={3}
              dataKey="value" nameKey="name" style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'btype', btype: d.name })}>
              {stats.typeDistribution.map((_,i) => <Cell key={i} fill={PIE_PAL[i % PIE_PAL.length]} />)}
            </Pie>
            <Tooltip content={tt()} />
            <Legend formatter={leg} />
          </PieChart>
        </ResponsiveContainer>
      );

    case 'organizers':
      return (
        <ResponsiveContainer width="100%" height={Math.max(260, stats.byOrganizer.length * 48)}>
          <BarChart data={stats.byOrganizer} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
            <CartesianGrid {...gridStyle} horizontal={false} />
            <XAxis type="number" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={115} tick={{ ...axisStyle, textAnchor: 'end' }} axisLine={false} tickLine={false} />
            <Tooltip content={tt()} />
            <Bar dataKey="value" name={t('seriesOrganizerCompletions')} fill={C.amber} radius={[0,4,4,0]}
              style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'organizer', org: d.name })} />
          </BarChart>
        </ResponsiveContainer>
      );

    case 'sr':
      return (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={stats.byYear.filter(y => y.srEarners > 0)} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={tt()} />
            <Bar dataKey="srEarners" name={t('seriesSr')} fill={C.rose} radius={[4,4,0,0]}
              style={{ cursor: 'pointer' }}
              onClick={(d: any) => openDD({ type: 'year', year: d.year })} />
          </BarChart>
        </ResponsiveContainer>
      );
  }
}

// ── Drill-down helpers ────────────────────────────────────────────
function getDDTitle(dd: DrillDown, t: TFunc): string {
  switch (dd.type) {
    case 'year':       return t('ddYearTitle', { year: dd.year });
    case 'distance':   return t('ddDistanceTitle', { dist: dd.dist });
    case 'cert':       return t('ddCertTitle', { cert: dd.cert });
    case 'btype':      return t('ddBtypeTitle', { btype: dd.btype });
    case 'organizer':  return t('ddOrganizerTitle', { org: dd.org });
  }
}

function renderDrillChart(dd: DrillDown, stats: CommunityStats, t: TFunc, dateLocale: string) {
  const tt = (fmt?: (v: number) => string) => (props: any) => <DarkTooltip {...props} fmt={fmt ?? (v => v.toLocaleString(dateLocale))} />;
  const leg = (v: string) => <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>{v}</span>;
  const noData = <p className="text-white/30 text-sm text-center py-8">{t('noData')}</p>;

  switch (dd.type) {
    case 'year': {
      const yearData = stats.byYear.find(y => y.year === dd.year);
      const detail   = stats.yearDetail[dd.year];
      if (!detail) return noData;
      return (
        <div>
          {yearData && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
              <MiniStat label={t('seriesCompletions')} value={yearData.completions.toLocaleString(dateLocale)} color={C.cyan} />
              <MiniStat label={t('seriesKm')}          value={`${yearData.km.toLocaleString(dateLocale)} km`}   color={C.blue} />
              <MiniStat label={t('seriesRiders')}      value={yearData.activeRiders.toString()}               color={C.green} />
              <MiniStat label={t('ddSrTitles')}        value={yearData.srEarners.toString()}                  color={C.rose} />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {detail.byDistance.length > 0 && (
              <div>
                <p className="text-white/35 text-[10px] uppercase tracking-wider mb-3">{t('ddDistanceDistribution')}</p>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={detail.byDistance} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={3} dataKey="value" nameKey="name">
                      {detail.byDistance.map((_,i) => <Cell key={i} fill={PIE_PAL[i % PIE_PAL.length]} />)}
                    </Pie>
                    <Tooltip content={tt()} />
                    <Legend formatter={leg} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            {detail.byOrganizer.length > 0 && (
              <div>
                <p className="text-white/35 text-[10px] uppercase tracking-wider mb-3">{t('ddByOrganizer')}</p>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={detail.byOrganizer} layout="vertical" margin={{ top: 0, right: 10, left: 8, bottom: 0 }}>
                    <XAxis type="number" tick={{ ...axisStyle, fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={100} tick={{ ...axisStyle, fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip content={tt()} />
                    <Bar dataKey="value" name={t('seriesOrganizerCompletions')} fill={C.cyan} radius={[0,3,3,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      );
    }

    case 'distance': {
      const trend = stats.distTrend[dd.dist] ?? [];
      if (!trend.length) return noData;
      return (
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={trend} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={tt()} />
            <Bar dataKey="value" name={t('ddDistanceCompletions', { dist: dd.dist })} fill={C.amber} radius={[4,4,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      );
    }

    case 'cert': {
      const trend = stats.certTrend[dd.cert] ?? [];
      if (!trend.length) return noData;
      const col = dd.cert === 'ACP' ? C.cyan : dd.cert === 'HAR' ? C.blue : C.purple;
      return (
        <ResponsiveContainer width="100%" height={250}>
          <LineChart data={trend} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={tt()} />
            <Line type="monotone" dataKey="value" name={dd.cert} stroke={col} strokeWidth={3}
              dot={{ fill: col, r: 4, strokeWidth: 0 }} activeDot={{ r: 7 }} />
          </LineChart>
        </ResponsiveContainer>
      );
    }

    case 'btype': {
      const trend = stats.typeTrend[dd.btype] ?? [];
      if (!trend.length) return noData;
      return (
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={trend} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={tt()} />
            <Bar dataKey="value" name={dd.btype} fill={C.indigo} radius={[4,4,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      );
    }

    case 'organizer': {
      const trend = stats.orgTrend[dd.org] ?? [];
      if (!trend.length) return noData;
      return (
        <ResponsiveContainer width="100%" height={250}>
          <AreaChart data={trend} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="gOrg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor={C.amber} stopOpacity={0.45} />
                <stop offset="95%" stopColor={C.amber} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="year" tick={axisStyle} axisLine={false} tickLine={false} />
            <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip content={tt()} />
            <Area type="monotone" dataKey="value" name={t('seriesOrganizerCompletions')} stroke={C.amber} strokeWidth={2.5} fill="url(#gOrg)" />
          </AreaChart>
        </ResponsiveContainer>
      );
    }
  }
}

// ── Main page ─────────────────────────────────────────────────────
export default function StatisticsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const enabled = usePageEnabled('results');
  const t = useTranslations('results');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';

  const [docs, setDocs]               = useState<Awaited<ReturnType<typeof getPublicMembers>> | null>(null);
  const [club, setClub]               = useState<ClubId>('ALL');
  const [clubNameToId, setClubNameToId] = useState<Record<string, string>>({});
  const [resolveOrg, setResolveOrg]   = useState<(og: unknown) => Organizer | null>(() => organizerResolver([]));
  const [loading, setLoading]         = useState(true);
  const [ready, setReady]             = useState(false);
  const [activeChart, setActiveChart] = useState<ChartId>('participations');
  const [dd, setDD]                   = useState<DrillDown | null>(null);
  const [ddVisible, setDDVis]         = useState(false);
  const ddRef                         = useRef<DrillDown | null>(null);

  useEffect(() => { ddRef.current = dd; }, [dd]);

  useEffect(() => {
    if (status === 'loading') return;
    if (!session) router.replace('/login');
  }, [session, status, router]);

  useEffect(() => {
    if (!session) return;
    Promise.all([
      getPublicMembers(),
      getDocs(collection(db, 'clubs')),
    ]).then(([docs, clubSnap]) => {
      const nameMap: Record<string, string> = {};
      clubSnap.docs.forEach(d => {
        const data = d.data();
        const names = [data.CLUB_NAME_SHORT_EN, data.CLUB_NAME_SHORT_GR].filter(Boolean) as string[];
        names.forEach(n => {
          const trimmed = n.trim();
          nameMap[trimmed] = d.id;
          if (trimmed.length > 22) nameMap[trimmed.slice(0, 22)] = d.id;
        });
      });
      setClubNameToId(nameMap);
      setResolveOrg(() => organizerResolver(clubNamesFrom(clubSnap.docs)));
      setDocs(docs);
      setLoading(false);
      setTimeout(() => setReady(true), 80);
    }).catch(e => { console.error(e); setLoading(false); });
  }, [session]);

  const stats = useMemo<CommunityStats | null>(
    () => (docs ? computeStats(docs, t, club, resolveOrg) : null),
    [docs, t, club, resolveOrg],
  );

  const closeDD = useCallback(() => {
    setDDVis(false);
    setTimeout(() => setDD(null), 330);
  }, []);

  const openDD = useCallback((newDD: DrillDown) => {
    const current = ddRef.current;
    if (current) {
      setDDVis(false);
      setTimeout(() => {
        setDD(newDD);
        requestAnimationFrame(() => requestAnimationFrame(() => setDDVis(true)));
      }, 220);
    } else {
      setDD(newDD);
      requestAnimationFrame(() => requestAnimationFrame(() => setDDVis(true)));
    }
  }, []);

  const switchChart = useCallback((id: ChartId) => {
    if (dd) closeDD();
    setActiveChart(id);
  }, [dd, closeDD]);

  if (status === 'loading' || enabled === null) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!session) return null;
  if (enabled === false) return <ComingSoon label={t('comingSoonLabel')} />;

  const at = stats?.allTime;
  const meta = CHARTS.find(c => c.id === activeChart)!;
  const metaInfo = chartInfo(activeChart, t);

  return (
    <div className="min-h-screen bg-[#0A1628] px-4 py-10">
      {/* Ghost GRC watermark */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-0 select-none">
        <img src="/grc-logo.png" alt="" className="w-[640px] h-[640px] object-contain" style={{ opacity: 0.045 }} />
      </div>

      <div className="max-w-4xl mx-auto relative z-10">

        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-white mb-2">{t('pageHeading')}</h1>
          <p className="text-white/40 text-sm">{t('pageSubhead')}</p>
        </div>

        {/* Club filter (sticky under the nav) */}
        <div className="sticky top-[73px] z-30 -mx-4 px-4 pt-2 pb-3 mb-6 bg-[#0A1628]/95 backdrop-blur">
          <div className="flex gap-2">
            {(['ALL', 'ACP', 'HAR'] as const).map(c => (
              <button key={c} onClick={() => setClub(c)} aria-pressed={club === c}
                className={`flex-1 px-3 py-2 rounded-full text-xs font-bold transition-all ${
                  club === c ? 'bg-white text-[#0A1628]' : 'text-white/40 hover:text-white/60 border border-white/10'
                }`}>
                {c === 'ALL' ? t('clubAll') : c === 'ACP' ? 'ΛΕ.ΠΟ.Τ.Ε.' : 'H.A.R.'}
              </button>
            ))}
          </div>
          <p className="text-white/35 text-[11px] leading-snug mt-2 px-1">{t('clubScopeInfo')}</p>
        </div>

        {/* Hero numbers */}
        {loading || !at ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-8">
            {[...Array(4)].map((_,i) => <div key={i} className="bg-white/5 border border-white/10 rounded-2xl p-3 h-20 animate-pulse" />)}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-8">
            <HeroStat target={at.uniqueRiders}                    label={t('heroRiders')}       color={C.cyan}   enabled={ready} dateLocale={dateLocale} />
            <HeroStat target={at.totalCompletions}                label={t('heroCompletions')}  color={C.blue}   enabled={ready} dateLocale={dateLocale} />
            <HeroStat target={at.totalKm}                         label={t('heroKm')}       suffix=" km" color={C.purple} enabled={ready} dateLocale={dateLocale} />
            <HeroStat target={Math.round(at.totalAscent / 1000)} label={t('heroAscentKm')} suffix=" km" color={C.green}  enabled={ready} dateLocale={dateLocale} />
          </div>
        )}

        {/* Chart buttons */}
        <div className="mb-5">
          <p className="text-white/30 text-[11px] uppercase tracking-widest mb-3">{t('analyticsLabel')}</p>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 sm:gap-2">
            {CHARTS.map(c => (
              <ChartBtn key={c.id} icon={c.icon} label={chartInfo(c.id, t).label} color={c.color}
                active={activeChart === c.id} onClick={() => switchChart(c.id)} />
            ))}
          </div>
        </div>

        {/* Main chart */}
        <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 sm:p-7 transition-shadow duration-500"
          style={{ boxShadow: `0 0 50px ${meta.color}12` }}>
          {loading ? (
            <div className="flex flex-col items-center justify-center h-64 gap-4">
              <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-white/30 text-sm">{t('analyzingData')}</p>
            </div>
          ) : stats ? (
            <>
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">{meta.icon}</span>
                  <span className="text-white font-semibold text-sm sm:text-base">{metaInfo.title}</span>
                </div>
                <span className="text-white/20 text-[10px] hidden sm:block">{t('clickToAnalyze')}</span>
              </div>
              {renderChart(activeChart, stats, openDD, t, dateLocale)}
            </>
          ) : null}
        </div>

        {/* Drill-down panel */}
        {dd && (() => {
          const orgLogoId = dd.type === 'organizer' ? (clubNameToId[dd.org] ?? null) : null;
          return (
            <div
              className="mt-4"
              style={{
                opacity: ddVisible ? 1 : 0,
                transform: ddVisible ? 'translateY(0)' : 'translateY(16px)',
                transition: 'opacity 0.33s ease, transform 0.33s ease',
              }}
            >
              {orgLogoId && (
                <div className="flex justify-center relative z-10">
                  <img loading="lazy"
                    src={`/logos/${orgLogoId}.png`}
                    alt={dd.type === 'organizer' ? dd.org : ''}
                    className="w-24 h-24 object-contain rounded-full border-2 border-white/10 bg-[#0c1a30] drop-shadow-2xl"
                    style={{ marginBottom: '-48px' }}
                    onError={(e) => { (e.target as HTMLImageElement).src = '/logos/000000.png'; }}
                  />
                </div>
              )}

              <div className="rounded-2xl border border-white/10 overflow-hidden">
                <div className={`flex items-center gap-3 px-5 bg-white/[0.04] border-b border-white/10
                  ${orgLogoId ? 'pt-14 pb-4' : 'py-4'}`}>
                  <button onClick={closeDD}
                    className="flex items-center gap-1.5 text-white/40 hover:text-white text-sm transition-colors shrink-0">
                    ← {t('back')}
                  </button>
                  <span className="text-white/15 shrink-0">|</span>
                  <span className="text-white/75 text-sm font-semibold truncate">{getDDTitle(dd, t)}</span>
                </div>
                <div className="p-5 sm:p-6 bg-[#0A1628]">
                  {stats && renderDrillChart(dd, stats, t, dateLocale)}
                </div>
              </div>
            </div>
          );
        })()}

      </div>
    </div>
  );
}