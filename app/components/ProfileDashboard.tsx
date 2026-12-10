'use client';

// ProfileDashboard.tsx
// Three new sections for profile/page.tsx:
//
//   A) ClubFilterBar  — tappable ΛΕ.ΠΟ.Τ.Ε. / H.A.R. logo toggles that
//                       filter ALL stats, Ορόσημα, Ταξίδι, Ιστορικό.
//                       Wrap everything below the header in <FilteredProfile>.
//
//   B) ActivityCardiograph — line chart (brevets/year) with BDI + consistency
//                            index cards. Matches Flutter _buildActivityCardiograph.
//
//   C) HistoryAnalysis  — always-visible chart: KM line (cyan), elevation line
//                         (amber), brevets bars (blue). Toggle each series.
//                         Matches Flutter HistoryChartScreen (landscape mode
//                         becomes horizontal scroll on web).
//
// INSTALL:
//   1. Copy to app/components/ProfileDashboard.tsx
//   2. In profile/page.tsx:
//        import { FilteredProfile } from '@/app/components/ProfileDashboard';
//        Wrap the body (everything after the header) with <FilteredProfile member={member} />
//        Pass member prop — FilteredProfile renders stats, Ορόσημα, Ταξίδι,
//        Επιτεύγματα, Cardiograph, HistoryAnalysis, and the YearCard list
//        all filtered by club selection.
//
// DEPENDENCIES: BrevetCards.tsx (YearCard + ClubsProvider), ProfileSections.tsx
// LOGOS: /public/logos/{lepoteId}.png and /public/logos/{harId}.png

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { YearCard, ClubsProvider } from './BrevetCards';
import BrevetInventory from './BrevetInventory';
import { OrosimaDiadomon, TaksidiXrono, Epiteugmata, FondDeCulotteCard, NextGoalCard } from './ProfileSections';

// ── Types ─────────────────────────────────────────────────────────────────────
interface BrevetEvent {
  n: string; d: number; t: string; as: number;
  dt: string; og: string; acp: string; har: string;
  mt: string; rt: string; pc?: number;
  rm?: string; ds?: string;
}
interface YearData { km: number; brevets: number; events: BrevetEvent[]; }
interface MemberProfile {
  id: string;
  firstName: string; lastName: string;
  fatherNameEl?: string;
  lepoteId: string; harId: string;
  isInsured: boolean; insuranceValue: string;
  totalKm: number; totalBrevets: number;
  pbpCount: number; lrmCount: number; flcCount: number;
  maxDist: number; sreCount?: number;
  history: Record<string, YearData>;
}

type Club = 'ALL' | 'ACP' | 'HAR';

// ── Πάνθεον ranking types (subset of /api/pantheon response) ───────────────────
interface RankEntry { name: string; lepoteId: string; harId: string }
interface KmRankEntry      extends RankEntry { totalKm: number }
interface AscentRankEntry  extends RankEntry { totalAscent: number }
interface BrevetsRankEntry extends RankEntry { totalBrevets: number }
interface FdcRankEntry     extends RankEntry { totalFdcHours: number }
interface ClubRankings {
  kmRanking: KmRankEntry[]; ascentRanking: AscentRankEntry[]; brevetsRanking: BrevetsRankEntry[];
}
interface PantheonBrief {
  kmRanking: KmRankEntry[]; ascentRanking: AscentRankEntry[]; brevetsRanking: BrevetsRankEntry[];
  fdcRanking: FdcRankEntry[];
  byClub: { ACP: ClubRankings; HAR: ClubRankings };
}

// Finds "me" in a sorted ranking array by matching lepoteId/harId — mirrors
// Flutter's _RankStats rank lookup (1-based position, or null if not present
// in this ranking, e.g. no brevets certified by the currently active club).
function findRank<T extends RankEntry>(arr: T[], lepoteId: string, harId: string): { rank: number; total: number } | null {
  const hasLepote = !!lepoteId && lepoteId !== '0';
  const hasHar    = !!harId    && harId    !== '0';
  if (!hasLepote && !hasHar) return null;
  const idx = arr.findIndex(m =>
    (hasLepote && m.lepoteId === lepoteId) || (hasHar && m.harId === harId));
  return idx === -1 ? null : { rank: idx + 1, total: arr.length };
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtNum(n: number, dateLocale: string = 'el-GR') {
  return n.toLocaleString(dateLocale);
}
function fmtDate(dt: string, dateLocale: string = 'el-GR'): string {
  if (!dt || dt === 'null') return '';
  try { const d = new Date(dt); if (!isNaN(d.getTime())) return d.toLocaleDateString(dateLocale,{day:'2-digit',month:'2-digit',year:'numeric'}); } catch {}
  const mmap: Record<string,string> = {'Ιαν':'01','Φεβ':'02','Μαρ':'03','Απρ':'04','Μαΐ':'05','Μαϊ':'05','Μάϊ':'05','Μάι':'05','Μαι':'05','Ιουν':'06','Ιουλ':'07','Αυγ':'08','Σεπ':'09','Οκτ':'10','Νοε':'11','Δεκ':'12'};
  let m = '??';
  for (const [k, v] of Object.entries(mmap)) { if (dt.includes(k)) { m = v; break; } }
  const yr = (dt.match(/\d{4}/) || ['????'])[0];
  const day = [...dt.matchAll(/(?<!\d)(\d{1,2})(?!\d)/g)].map(x=>parseInt(x[0])).find(v=>v>=1&&v<=31) ?? 0;
  return `${String(day).padStart(2,'0')}/${m}/${yr}`;
}

// Filter history by club, same logic as Flutter _filteredHistory
function filterHistory(history: Record<string, YearData>, club: Club): Record<string, YearData> {
  if (club === 'ALL') return history;
  const result: Record<string, YearData> = {};
  Object.entries(history).forEach(([year, y]) => {
    const filtered = y.events.filter(e =>
      club === 'ACP'
        ? (e.acp ?? '').toString().trim() !== ''
        : (e.har ?? '').toString().trim() !== ''
    );
    if (filtered.length === 0) return;
    const km = filtered.reduce((s, e) => s + (parseFloat(String(e.d)) || 0), 0);
    result[year] = { km, brevets: filtered.length, events: filtered };
  });
  return result;
}

function totalKm(history: Record<string, YearData>) {
  return Object.values(history).reduce((s, y) => s + y.km, 0);
}
function totalBrevets(history: Record<string, YearData>) {
  return Object.values(history).reduce((s, y) => s + y.brevets, 0);
}
function totalElevation(history: Record<string, YearData>) {
  return Object.values(history).reduce((s, y) =>
    s + y.events.reduce((es, e) => es + (parseFloat(String(e.as)) || 0), 0), 0);
}
function srCount(history: Record<string, YearData>) {
  return Object.values(history).filter(y => {
    const ds = y.events.map(e => parseFloat(String(e.d)));
    return ds.some(d => d>=200&&d<300) && ds.some(d => d>=300&&d<400) &&
           ds.some(d => d>=400&&d<600) && ds.some(d => d>=600);
  }).length;
}

// ══════════════════════════════════════════════════════════════════════════════
// A) CLUB FILTER BAR
// ══════════════════════════════════════════════════════════════════════════════
function ClubFilterBar({ member, active, onToggle }: {
  member: MemberProfile;
  active: Club;
  onToggle: (c: Club) => void;
}) {
  const t = useTranslations('profileDashboard');
  const hasLepote = member.lepoteId && member.lepoteId !== '0' && member.lepoteId !== '';
  const hasHar    = member.harId    && member.harId    !== '0' && member.harId    !== '';

  if (!hasLepote && !hasHar) return null;

  function Logo({ club, id, label, logoFile }: { club: 'ACP'|'HAR'; id: string; label: string; logoFile: string }) {
    const isActive  = active === club;
    const isOther   = active !== 'ALL' && active !== club;
    const color     = club === 'ACP' ? '#1a3a7a' : '#4a148c';
    const glow      = club === 'ACP' ? 'rgba(26,58,122,0.5)' : 'rgba(74,20,140,0.5)';

    return (
      <button
        onClick={() => onToggle(club)}
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
          opacity: isOther ? 0.22 : 1,
          transform: isActive ? 'scale(1.08)' : isOther ? 'scale(0.92)' : 'scale(1)',
          transition: 'all 0.22s ease',
          padding: 10,
        }}
      >
        {/* Logo with glow ring when active */}
        <div style={{
          padding: 8,
          borderRadius: '50%',
          border: isActive ? `2.5px solid ${color}` : '2.5px solid transparent',
          boxShadow: isActive ? `0 0 22px ${glow}` : 'none',
          transition: 'all 0.22s ease',
          background: isActive ? `${color}12` : 'transparent',
        }}>
          <img
            src={`/logos/${logoFile}.png`}
            alt={label}
            style={{
              width: 110, height: 110, objectFit: 'contain',
              filter: isOther ? 'grayscale(100%)' : 'none',
              transition: 'filter 0.22s',
            }}
            onError={ev => {
              (ev.target as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>

        {/* Label */}
        <div style={{
          fontSize: 14, fontWeight: isActive ? 700 : 600,
          color: isActive ? color : 'rgba(255,255,255,0.75)',
          transition: 'color 0.22s',
          letterSpacing: 0.5,
        }}>{label}</div>

        {/* Member ID chip */}
        <div style={{
          padding: '5px 14px',
          borderRadius: 10,
          border: `${isActive ? 2 : 1}px solid ${isActive ? color : 'rgba(255,255,255,0.25)'}`,
          background: isActive ? `${color}18` : 'rgba(255,255,255,0.07)',
          fontSize: 18, fontWeight: 700,
          color: isActive ? color : 'rgba(255,255,255,0.7)',
          transition: 'all 0.22s',
          fontFamily: 'Courier New, monospace',
        }}>{id}</div>
      </button>
    );
  }

  return (
    <div style={{
      background: 'rgba(255,255,255,0.05)',
      border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 16, padding: '20px 20px 14px', marginBottom: 20,
    }}>
      {/* Club logos row */}
      <div style={{ display: 'flex', justifyContent: 'space-evenly', alignItems: 'center', gap: 16 }}>
        {hasLepote && <Logo club="ACP" id={member.lepoteId} label="ΛΕ.ΠΟ.Τ.Ε." logoFile="650000" />}

        {hasLepote && hasHar && (
          <div style={{ width: 1, height: 100, background: 'rgba(255,255,255,0.15)' }} />
        )}

        {hasHar && <Logo club="HAR" id={member.harId} label="H.A.R." logoFile="659999" />}
      </div>

      {/* Filter status line */}
      <div style={{ textAlign: 'center', marginTop: 12, fontSize: 13 }}>
        {active === 'ALL' ? (
          <span style={{ color: 'rgba(255,255,255,0.7)', fontStyle: 'italic', fontWeight: 500 }}>
            {(hasLepote || hasHar) ? t('filterHint') : ''}
          </span>
        ) : (
          <span style={{ color: active === 'ACP' ? '#60a5fa' : '#a78bfa', fontWeight: 700, fontSize: 13 }}>
            {t('filterShowingPrefix')}{active === 'ACP' ? t('filterAcpOnly') : t('filterHarOnly')}
            {' '}
            <button onClick={() => onToggle(active)}
              style={{
                fontSize: 11, fontWeight: 700, cursor: 'pointer',
                background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: 6, padding: '2px 10px', color: 'rgba(255,255,255,0.85)',
                marginLeft: 6,
              }}>
              {t('filterResetAll')}
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Stat card (used in the totals row)
// ══════════════════════════════════════════════════════════════════════════════
function StatCard({ emoji, value, label, unit, color }: {
  emoji: string; value: string; label: string; unit: string; color: string;
}) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 12, padding: '16px 10px', textAlign: 'center', flex: 1,
    }}>
      <div style={{ fontSize: 26, marginBottom: 6 }}>{emoji}</div>
      <div style={{ fontWeight: 700, fontSize: 22, color }}>
        {value} <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', fontWeight: 400 }}>{unit}</span>
      </div>
      <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13, marginTop: 5, fontWeight: 500 }}>{label}</div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// KPI ROW — full-width stacked card (matches Flutter _buildKpiRow)
// ══════════════════════════════════════════════════════════════════════════════
function KpiRow({ emoji, title, badge, color, value, sub, progress }: {
  emoji?: string; title: string; badge: string;
  color: string; value: string; sub: string; progress: number;
}) {
  const pct = `${Math.max(0, Math.min(1, progress)) * 100}%`;
  return (
    <div style={{
      width: '100%', padding: '12px 14px 13px', borderRadius: 12,
      border: `1px solid ${color}70`, background: `${color}14`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
        {emoji && <span style={{ fontSize: 17 }}>{emoji}</span>}
        <span style={{ flex: 1, fontSize: 15, fontWeight: 700, color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
        <span style={{ padding: '3px 12px', borderRadius: 20, border: `1px solid ${color}aa`, background: `${color}30`, fontSize: 12, fontWeight: 700, color, whiteSpace: 'nowrap' }}>{badge}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 26, fontWeight: 700, color, lineHeight: 1 }}>{value}</span>
        <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', fontWeight: 500, paddingBottom: 3, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</span>
      </div>
      <div style={{ height: 7, borderRadius: 4, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
        <div style={{ width: pct, height: '100%', borderRadius: 4, background: color }} />
      </div>
    </div>
  );
}

// ── Distance Profile Card ─────────────────────────────────────────────────────
// Buckets and type names match Flutter _buildActivityCardiograph exactly:
//   ≤250 → Voyager, ≤350 → Cruiser, ≤450 → Nightrider, <1000 → Hardcore, ≥1000 → Legendary
function DistanceProfileCard({ b200, b300, b400, b6, b10, total }: {
  b200: number; b300: number; b400: number; b6: number; b10: number; total: number;
}) {
  const t = useTranslations('profileDashboard');
  if (total === 0) return null;
  const buckets = [
    { n: b200, color: '#90CAF9', label: '200',   type: 'Voyager' },
    { n: b300, color: '#66BB6A', label: '300',   type: 'Cruiser' },
    { n: b400, color: '#7986CB', label: '400',   type: 'Nightrider' },
    { n: b6,   color: '#FF7043', label: '600+',  type: 'Hardcore' },
    { n: b10,  color: '#CE93D8', label: '1000+', type: 'Legendary' },
  ];
  const top = buckets.reduce((t, b) => b.n > t.n ? b : t, buckets[0]);
  const active = buckets.filter(b => b.n > 0);

  return (
    <div style={{
      width: '100%', padding: '12px 14px 13px', borderRadius: 12,
      border: '1px solid rgba(144,164,174,0.4)', background: 'rgba(120,144,156,0.1)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 11 }}>
        <span style={{ fontSize: 17 }}>🛣️</span>
        <span style={{ flex: 1, fontSize: 15, fontWeight: 700, color: top.color }}>{t('distanceProfileTitle')}</span>
        <span style={{ padding: '3px 12px', borderRadius: 20, border: `1px solid ${top.color}99`, background: `${top.color}18`, fontSize: 12, fontWeight: 700, color: top.color }}>{top.type}</span>
      </div>
      {/* Proportional band bar */}
      <div style={{ display: 'flex', borderRadius: 6, overflow: 'hidden', height: 12, marginBottom: 11, gap: 2 }}>
        {active.map((b, i) => (
          <div key={i} style={{ flex: b.n, background: b.color }} />
        ))}
      </div>
      {/* Legend */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px' }}>
        {active.map((b, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <div style={{ width: 10, height: 10, borderRadius: 3, background: b.color }} />
            <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', fontWeight: 500 }}>
              {b.label} · {Math.round(b.n / total * 100)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Dual-club balance bar ──────────────────────────────────────────────────────
// Shown only for riders certified by BOTH clubs — mirrors Flutter's dualClub
// balance scene (ACP km share vs HAR km share, real club logos).
function DualClubBalanceCard({ acpKm, harKm }: { acpKm: number; harKm: number }) {
  const t = useTranslations('profileDashboard');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  if (acpKm <= 0 || harKm <= 0) return null;
  const total   = acpKm + harKm;
  const acpPct  = Math.round(acpKm / total * 100);
  const harPct  = 100 - acpPct;
  const acpColor = '#1a3a7a', harColor = '#4a148c';
  return (
    <div style={{
      width: '100%', padding: '12px 14px 13px', borderRadius: 12,
      border: '1px solid rgba(167,139,250,0.4)', background: 'rgba(74,20,140,0.08)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 11 }}>
        <span style={{ fontSize: 17 }}>⚖️</span>
        <span style={{ flex: 1, fontSize: 15, fontWeight: 700, color: '#a78bfa' }}>{t('clubBalanceTitle')}</span>
        <span style={{ padding: '3px 12px', borderRadius: 20, border: '1px solid rgba(167,139,250,0.6)', background: 'rgba(167,139,250,0.15)', fontSize: 12, fontWeight: 700, color: '#a78bfa' }}>
          {acpPct}% / {harPct}%
        </span>
      </div>
      <div style={{ display: 'flex', borderRadius: 6, overflow: 'hidden', height: 12, marginBottom: 11 }}>
        <div style={{ flex: acpPct, background: acpColor }} />
        <div style={{ flex: harPct, background: harColor }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img src="/logos/650000.png" alt="ΛΕ.ΠΟ.Τ.Ε." style={{ width: 22, height: 22, objectFit: 'contain' }}
            onError={ev => { (ev.target as HTMLImageElement).style.display = 'none'; }} />
          <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)', fontWeight: 500 }}>
            ΛΕ.ΠΟ.Τ.Ε. · {fmtNum(Math.round(acpKm), dateLocale)} km
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)', fontWeight: 500 }}>
            H.A.R. · {fmtNum(Math.round(harKm), dateLocale)} km
          </span>
          <img src="/logos/659999.png" alt="H.A.R." style={{ width: 22, height: 22, objectFit: 'contain' }}
            onError={ev => { (ev.target as HTMLImageElement).style.display = 'none'; }} />
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// B) RIDER IDENTITY (formerly Activity Cardiograph)
// Matches Flutter _buildActivityCardiograph with new KPI layout
// ══════════════════════════════════════════════════════════════════════════════
const KPI_INFO = [
  { emoji: '⚡', color: '#9C27B0' },
  { emoji: '📅', color: '#4CAF50' },
  { emoji: '🏆', color: '#f59e0b' },
  { emoji: '🛣️', color: '#1976D2' },
];

function kpiInfo(index: number, t: ReturnType<typeof useTranslations>) {
  switch (index) {
    case 0: return { title: t('kpiRhythmTitle'), text: t('kpiRhythmText') };
    case 1: return { title: t('kpiConsistencyTitle'), text: t('kpiConsistencyText') };
    case 2: return { title: t('kpiSrTitle'), text: t('kpiSrText') };
    default: return { title: t('distanceProfileTitle'), text: t('kpiDistanceProfileText') };
  }
}

function ActivityCardiograph({ history, member, activeClub, pantheon }: {
  history: Record<string, YearData>;
  member: MemberProfile;
  activeClub: Club;
  pantheon: PantheonBrief | null;
}) {
  const t = useTranslations('profileDashboard');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tooltip, setTooltip] = useState<{x:number;y:number;year:number;count:number}|null>(null);
  const [showInfo, setShowInfo] = useState(false);

  // Build data — all years from first to last, filling gaps with 0
  const years = useMemo(() => {
    const ys = Object.keys(history).map(Number).sort((a,b)=>a-b);
    if (!ys.length) return [];
    const all: number[] = [];
    for (let y = ys[0]; y <= ys[ys.length-1]; y++) all.push(y);
    return all;
  }, [history]);

  const counts = useMemo(() =>
    years.map(y => history[String(y)]?.brevets ?? 0),
  [years, history]);

  const maxCount   = useMemo(() => Math.max(...counts, 1), [counts]);
  const totalBrevs = useMemo(() => counts.reduce((a,b)=>a+b,0), [counts]);
  const activeYrs  = useMemo(() => counts.filter(c=>c>0).length, [counts]);
  const peakIdx    = useMemo(() => counts.indexOf(Math.max(...counts)), [counts]);
  const peakYear   = years[peakIdx] ?? 0;
  const firstYear  = years[0] ?? 0;
  const lastYear   = years[years.length-1] ?? 0;
  const nowYear    = new Date().getFullYear();
  const yearsInSport = lastYear - firstYear + 1;

  // Last active year
  let lastActiveYear = firstYear, lastActiveCount = 0;
  for (let i = years.length-1; i >= 0; i--) {
    if (counts[i] > 0) { lastActiveYear = years[i]; lastActiveCount = counts[i]; break; }
  }

  // Rhythm (brevets / active year)
  const rhythm = activeYrs > 0 ? totalBrevs / activeYrs : 0;
  const rhythmLabel = rhythm>=10?t('rhythmTop'):rhythm>=5?t('rhythmDedicated'):rhythm>=2?t('rhythmRegular'):t('rhythmCasual');
  const rhythmEmoji = rhythm>=10?'🔥':rhythm>=5?'💪':rhythm>=2?'🚴':'🌱';
  const rhythmColor = rhythm>=10?'#FF6B35':rhythm>=5?'#9C27B0':rhythm>=2?'#1976D2':'#4CAF50';

  // Consistency
  const consistency = yearsInSport > 0 ? (activeYrs / yearsInSport) * 100 : 0;
  const conLabel = consistency>=80?t('consistencySteady'):consistency>=50?t('consistencyRegular'):consistency>=25?t('consistencyRelaxed'):t('consistencySporadic');
  const conColor = consistency>=80?'#4CAF50':consistency>=50?'#1976D2':consistency>=25?'#FF9800':'#9E9E9E';

  // Streak — consecutive recent active years
  const recentActive = [...years].reverse().filter(y => (history[String(y)]?.brevets ?? 0) > 0);
  let streak = 0;
  if (recentActive.length > 0) {
    streak = 1;
    for (let i = 1; i < recentActive.length; i++) {
      if (recentActive[i] === recentActive[i-1] - 1) streak++;
      else break;
    }
  }

  // SR years
  const srYears = Object.values(history).filter(y => {
    const ds = y.events.map(e => parseFloat(String(e.d)));
    return ds.some(d=>d>=200&&d<300) && ds.some(d=>d>=300&&d<400) &&
           ds.some(d=>d>=400&&d<600) && ds.some(d=>d>=600);
  }).length;

  // Distance profile buckets — matches Flutter thresholds exactly
  let b200 = 0, b300 = 0, b400 = 0, b6 = 0, b10 = 0;
  Object.values(history).forEach(y => y.events.forEach(e => {
    const d = parseFloat(String(e.d));
    if (d <= 0)        return;
    if (d <= 250)      b200++;
    else if (d <= 350) b300++;
    else if (d <= 450) b400++;
    else if (d < 1000) b6++;
    else               b10++;
  }));
  const distTotal = b200 + b300 + b400 + b6 + b10;

  // Per-club SR (exact distances 200/300/400/600, same logic as YearCard / Flutter)
  const ok = (s: string) => !!s && s !== 'null' && s !== '---' && s.trim() !== '';
  const acpSrYears = Object.values(history).filter(y => {
    const e = y.events;
    return e.some(x => String(x.d) === '200' && ok(x.acp)) &&
           e.some(x => String(x.d) === '300' && ok(x.acp)) &&
           e.some(x => String(x.d) === '400' && ok(x.acp)) &&
           e.some(x => String(x.d) === '600' && ok(x.acp));
  }).length;
  const harSrYears = Object.values(history).filter(y => {
    const e = y.events;
    return e.some(x => String(x.d) === '200' && ok(x.har)) &&
           e.some(x => String(x.d) === '300' && ok(x.har)) &&
           e.some(x => String(x.d) === '400' && ok(x.har)) &&
           e.some(x => String(x.d) === '600' && ok(x.har));
  }).length;

  // National rankings (km/ascent/brevets for the active club filter, FdC hours
  // club-agnostic) — mirrors Flutter's _RankStats.compute() rank lookup.
  const clubRankings = useMemo(() => {
    if (!pantheon) return null;
    return activeClub === 'ALL'
      ? { kmRanking: pantheon.kmRanking, ascentRanking: pantheon.ascentRanking, brevetsRanking: pantheon.brevetsRanking }
      : pantheon.byClub[activeClub];
  }, [pantheon, activeClub]);
  const kmRank      = useMemo(() => clubRankings ? findRank(clubRankings.kmRanking, member.lepoteId, member.harId) : null, [clubRankings, member.lepoteId, member.harId]);
  const ascentRank   = useMemo(() => clubRankings ? findRank(clubRankings.ascentRanking, member.lepoteId, member.harId) : null, [clubRankings, member.lepoteId, member.harId]);
  const brevetsRank = useMemo(() => clubRankings ? findRank(clubRankings.brevetsRanking, member.lepoteId, member.harId) : null, [clubRankings, member.lepoteId, member.harId]);
  const fdcRank      = useMemo(() => pantheon ? findRank(pantheon.fdcRanking, member.lepoteId, member.harId) : null, [pantheon, member.lepoteId, member.harId]);

  // Dual-club balance — always computed from the FULL unfiltered history
  const acpKmForBalance = useMemo(() => totalKm(filterHistory(member.history, 'ACP')), [member.history]);
  const harKmForBalance = useMemo(() => totalKm(filterHistory(member.history, 'HAR')), [member.history]);

  // Most recent brevet in the last active year, sorted by full date
  const lastBrevetInfo = (() => {
    const yr = history[String(lastActiveYear)];
    if (!yr?.events.length) return null;
    const mIdx: Record<string,number> = {'Ιαν':1,'Φεβ':2,'Μαρ':3,'Απρ':4,'Μαΐ':5,'Μαϊ':5,'Μάϊ':5,'Μάι':5,'Μαι':5,'Ιουν':6,'Ιουλ':7,'Αυγ':8,'Σεπ':9,'Οκτ':10,'Νοε':11,'Δεκ':12};
    const dv = (dt: string) => {
      const mon = Object.entries(mIdx).find(([k]) => dt.includes(k))?.[1] ?? 0;
      const day = [...dt.matchAll(/(?<!\d)(\d{1,2})(?!\d)/g)].map(x=>parseInt(x[0])).find(v=>v>=1&&v<=31)??0;
      return mon*100+day;
    };
    return yr.events.reduce<BrevetEvent|null>((best, e) =>
      e.dt && (!best || dv(e.dt) > dv(best.dt)) ? e : best, null);
  })();

  const CHART_H  = 160;
  const PAD_L    = 32;
  const PAD_R    = 16;
  const PAD_T    = 16;
  const PAD_B    = 40;
  const DOT_STEP = Math.max(38, Math.min(60, 800 / Math.max(years.length, 1)));
  const chartW   = PAD_L + PAD_R + years.length * DOT_STEP;

  // Draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !years.length) return;
    canvas.width  = chartW;
    canvas.height = CHART_H + PAD_T + PAD_B;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const xOf = (i: number) => PAD_L + i * DOT_STEP + DOT_STEP / 2;
    const yOf = (c: number) => PAD_T + (1 - c / maxCount) * CHART_H;

    // Grid lines
    const gridSteps = 4;
    for (let g = 0; g <= gridSteps; g++) {
      const yg = PAD_T + (g / gridSteps) * CHART_H;
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(PAD_L, yg); ctx.lineTo(chartW - PAD_R, yg); ctx.stroke();
      const val = Math.round(maxCount * (1 - g/gridSteps));
      if (val > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.font = '9px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(String(val), PAD_L - 4, yg + 3);
      }
    }

    // Under-line fill
    if (years.length > 1) {
      ctx.beginPath();
      ctx.moveTo(xOf(0), yOf(counts[0]));
      for (let i = 1; i < years.length; i++) {
        const x0=xOf(i-1), y0=yOf(counts[i-1]);
        const x1=xOf(i),   y1=yOf(counts[i]);
        const cx=(x0+x1)/2;
        ctx.bezierCurveTo(cx,y0,cx,y1,x1,y1);
      }
      ctx.lineTo(xOf(years.length-1), PAD_T+CHART_H);
      ctx.lineTo(xOf(0), PAD_T+CHART_H);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, PAD_T, 0, PAD_T+CHART_H);
      grad.addColorStop(0,  'rgba(255,221,0,0.22)');
      grad.addColorStop(1,  'rgba(255,221,0,0)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Line
      ctx.beginPath();
      ctx.moveTo(xOf(0), yOf(counts[0]));
      for (let i = 1; i < years.length; i++) {
        const x0=xOf(i-1), y0=yOf(counts[i-1]);
        const x1=xOf(i),   y1=yOf(counts[i]);
        const cx=(x0+x1)/2;
        ctx.bezierCurveTo(cx,y0,cx,y1,x1,y1);
      }
      ctx.strokeStyle = '#FFDD00';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Dots + year labels
    years.forEach((yr, i) => {
      const x = xOf(i), y = yOf(counts[i]);
      const isPeak   = i === peakIdx;
      const isLast   = yr === lastActiveYear;
      const isEmpty  = counts[i] === 0;

      // Dot
      ctx.beginPath();
      const r = isEmpty ? 2 : isPeak ? 5 : isLast ? 6 : Math.max(2, Math.min(5, counts[i]/maxCount*5));
      ctx.arc(x, y, r, 0, Math.PI*2);
      ctx.fillStyle = isPeak ? '#f00' : isLast ? '#FFDD00' : isEmpty ? 'rgba(255,255,255,0.2)' : 'rgba(255,221,0,0.7)';
      ctx.fill();
      if (isLast && !isEmpty) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      }

      // Year label — larger and brighter
      const step = years.length > 20 ? 2 : 1;
      if (i % step === 0) {
        ctx.save();
        ctx.translate(x, PAD_T + CHART_H + 10);
        ctx.rotate(-0.5);
        ctx.fillStyle = isLast ? '#FFDD00' : 'rgba(255,255,255,0.85)';
        ctx.font = `bold 12px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(String(yr), 0, 0);
        ctx.restore();
      }
    });
  }, [years, counts, maxCount, peakIdx, lastActiveYear, chartW]);

  // Mouse interaction for tooltip
  function handleMouseMove(ev: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current; if (!canvas || !years.length) return;
    const rect = canvas.getBoundingClientRect();
    const mx = (ev.clientX - rect.left) * (canvas.width / rect.width);
    const DOT_STEP_actual = (canvas.width - PAD_L - PAD_R) / years.length;
    const idx = Math.round((mx - PAD_L - DOT_STEP_actual/2) / DOT_STEP_actual);
    if (idx >= 0 && idx < years.length) {
      setTooltip({ x: ev.clientX - rect.left, y: 10, year: years[idx], count: counts[idx] });
    } else {
      setTooltip(null);
    }
  }

  if (!years.length) return null;

  return (
    <div style={{
      background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 16, overflow: 'hidden', marginBottom: 24,
    }}>
      {/* Header */}
      <div style={{
        background: '#0D3B5E', padding: '12px 20px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 20 }}>📈</span>
          <span style={{ color: '#fff', fontWeight: 700, fontSize: 17 }}>{t('riderIdentityTitle')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>{t('brevetsPerYear')}</span>
          <button
            onClick={() => setShowInfo(v => !v)}
            title={t('infoTooltipTitle')}
            style={{
              background: showInfo ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.12)',
              border: '1px solid rgba(255,255,255,0.3)',
              borderRadius: '50%', width: 28, height: 28,
              cursor: 'pointer', color: '#fff', fontSize: 14, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'background 0.2s',
            }}
          >ℹ</button>
        </div>
      </div>

      {/* Info panel */}
      {showInfo && (
        <div style={{
          background: 'rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(255,255,255,0.1)',
          padding: '16px 16px 8px',
        }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.9)', margin: '0 0 12px' }}>
            {t('infoTooltipTitle')}
          </p>
          {KPI_INFO.map((item, i) => {
            const info = kpiInfo(i, t);
            return (
              <div key={i} style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
                <span style={{
                  fontSize: 18, flexShrink: 0, width: 28, height: 28,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: '50%', background: `${item.color}25`,
                }}>{item.emoji}</span>
                <div>
                  <p style={{ margin: '0 0 2px', fontSize: 13, fontWeight: 700, color: item.color }}>{info.title}</p>
                  <p style={{ margin: 0, fontSize: 12, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>{info.text}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Top stats row */}
      <div style={{
        display: 'flex', justifyContent: 'space-around', padding: '12px 16px',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}>
        {[
          { v: String(totalBrevs), l: t('totalBrevetsLabel'),          c: '#06b6d4' },
          { v: `${peakYear}`,      l: t('recordLabel', { count: counts[peakIdx] }), c: '#f87171' },
          { v: String(activeYrs),  l: t('activeYearsLabel'),              c: '#4ade80' },
        ].map((s, i) => (
          <div key={i} style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: s.c }}>{s.v}</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 3 }}>{s.l}</div>
          </div>
        ))}
      </div>

      {/* 4 stacked KPI rows */}
      <div style={{ padding: '12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <KpiRow
          emoji={rhythmEmoji}
          title={t('kpiRhythmTitle')}
          badge={rhythmLabel}
          color={rhythmColor}
          value={rhythm.toFixed(1)}
          sub={t('brevetsPerActiveYear')}
          progress={Math.min(1, rhythm / 10)}
        />
        <KpiRow
          emoji="📊"
          title={t('kpiConsistencyTitle')}
          badge={conLabel}
          color={conColor}
          value={`${consistency.toFixed(0)}%`}
          sub={t('yearsStreak', { active: activeYrs, total: yearsInSport, streak })}
          progress={consistency / 100}
        />
        <DistanceProfileCard b200={b200} b300={b300} b400={b400} b6={b6} b10={b10} total={distTotal} />
        <KpiRow
          emoji="🏆"
          title={t('kpiSrTitle')}
          badge={srYears > 0 ? `×${srYears}` : '—'}
          color="#f59e0b"
          value={`${srYears} / ${activeYrs}`}
          sub={acpSrYears > 0 && harSrYears > 0
            ? t('srPerClub', { acp: acpSrYears, har: harSrYears })
            : t('srFullSeriesYears')}
          progress={activeYrs > 0 ? srYears / activeYrs : 0}
        />
        {kmRank && (
          <KpiRow emoji="🗺️" title={t('rankKmTitle')} badge={`#${kmRank.rank}`} color="#06b6d4"
            value={t('rankPosition', { rank: kmRank.rank })}
            sub={t('rankSubFromTotal', { total: kmRank.total, clubSuffix: activeClub !== 'ALL' ? ` (${activeClub === 'ACP' ? 'ΛΕ.ΠΟ.Τ.Ε.' : 'H.A.R.'})` : '' })}
            progress={kmRank.total > 1 ? 1 - (kmRank.rank - 1) / (kmRank.total - 1) : 1} />
        )}
        {ascentRank && (
          <KpiRow emoji="⛰️" title={t('rankAscentTitle')} badge={`#${ascentRank.rank}`} color="#a78bfa"
            value={t('rankPosition', { rank: ascentRank.rank })}
            sub={t('rankSubFromTotal', { total: ascentRank.total, clubSuffix: activeClub !== 'ALL' ? ` (${activeClub === 'ACP' ? 'ΛΕ.ΠΟ.Τ.Ε.' : 'H.A.R.'})` : '' })}
            progress={ascentRank.total > 1 ? 1 - (ascentRank.rank - 1) / (ascentRank.total - 1) : 1} />
        )}
        {brevetsRank && (
          <KpiRow emoji="🏁" title={t('rankBrevetsTitle')} badge={`#${brevetsRank.rank}`} color="#f59e0b"
            value={t('rankPosition', { rank: brevetsRank.rank })}
            sub={t('rankSubFromTotal', { total: brevetsRank.total, clubSuffix: activeClub !== 'ALL' ? ` (${activeClub === 'ACP' ? 'ΛΕ.ΠΟ.Τ.Ε.' : 'H.A.R.'})` : '' })}
            progress={brevetsRank.total > 1 ? 1 - (brevetsRank.rank - 1) / (brevetsRank.total - 1) : 1} />
        )}
        {fdcRank && (
          <KpiRow emoji="🍑" title={t('fdcRankTitle')} badge={`#${fdcRank.rank}`} color="#ec4899"
            value={t('rankPosition', { rank: fdcRank.rank })}
            sub={t('fdcRankSub', { total: fdcRank.total })}
            progress={fdcRank.total > 1 ? 1 - (fdcRank.rank - 1) / (fdcRank.total - 1) : 1} />
        )}
        <DualClubBalanceCard acpKm={acpKmForBalance} harKm={harKmForBalance} />
      </div>

      {/* Chart label */}
      <div style={{ padding: '2px 40px 6px', fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.55)' }}>
        {t('activityHistoryLabel', { first: firstYear, last: lastYear })}
      </div>

      {/* Chart canvas */}
      <div style={{
        margin: '0 12px 8px', borderRadius: 12, background: 'rgba(10,22,40,0.9)',
        overflowX: 'auto', position: 'relative',
      }}>
        <canvas
          ref={canvasRef}
          style={{ display: 'block', cursor: 'crosshair' }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setTooltip(null)}
        />
        {tooltip && (
          <div style={{
            position: 'absolute', top: tooltip.y, left: Math.min(tooltip.x + 8, chartW - 100),
            background: '#162436', border: '1px solid #FFDD00',
            borderRadius: 6, padding: '4px 8px', pointerEvents: 'none', zIndex: 10,
          }}>
            <div style={{ color: '#FFDD00', fontSize: 11, fontWeight: 700 }}>{tooltip.year}</div>
            <div style={{ color: '#fff', fontSize: 11 }}>
              {tooltip.count === 0 ? t('noActivity') : t('brevetsSuffix', { count: tooltip.count })}
            </div>
          </div>
        )}
      </div>

      {/* Last activity status */}
      <div style={{
        margin: '0 12px 14px', border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 8, padding: '8px 12px', background: 'rgba(255,255,255,0.04)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{
            width: 8, height: 8, borderRadius: '50%',
            background: lastActiveYear >= nowYear - 1 ? '#4ade80' : '#fb923c',
            flexShrink: 0,
          }} />
          <span style={{ fontSize: 11, fontWeight: 500, color: 'rgba(255,255,255,0.65)' }}>
            {lastActiveYear >= nowYear - 1
              ? t('activeStatus', { year: lastActiveYear, count: lastActiveCount })
              : t('inactiveStatus', { year: lastActiveYear, years: nowYear - lastActiveYear })}
          </span>
        </div>
        {lastBrevetInfo && (
          <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.07)', fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>
            🚴 <span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.75)' }}>{lastBrevetInfo.n}</span>
            {' · '}{fmtDate(lastBrevetInfo.dt, dateLocale)}{' · '}{lastBrevetInfo.d}km
          </div>
        )}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// C) HISTORY ANALYSIS CHART
// KM line (cyan) + elevation line (amber) + brevets bars (blue), all toggleable
// Always visible on web — no button required
// ══════════════════════════════════════════════════════════════════════════════
function HistoryAnalysis({ history }: { history: Record<string, YearData> }) {
  const t = useTranslations('profileDashboard');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  const canvasRef  = useRef<HTMLCanvasElement>(null);
  const [showKm,   setShowKm]   = useState(true);
  const [showEl,   setShowEl]   = useState(true);
  const [showBrv,  setShowBrv]  = useState(true);
  const [tooltip,  setTooltip]  = useState<{x:number;y:number;year:string;km:number;el:number;brv:number}|null>(null);

  const sortedYears = useMemo(() =>
    Object.keys(history).sort((a,b) => a.localeCompare(b)),
  [history]);

  const data = useMemo(() => sortedYears.map(yr => {
    const y = history[yr];
    const el = y.events.reduce((s,e)=>s+(parseFloat(String(e.as))||0),0);
    return { year: yr, km: y.km, el, brv: y.brevets };
  }), [sortedYears, history]);

  const maxKm  = useMemo(() => Math.max(...data.map(d=>d.km),  1), [data]);
  const maxEl  = useMemo(() => Math.max(...data.map(d=>d.el),  1), [data]);
  const maxBrv = useMemo(() => Math.max(...data.map(d=>d.brv), 1), [data]);

  const CHART_H  = 200;
  const PAD_L    = 52;  // left: km axis
  const PAD_R    = 52;  // right: elevation axis
  const PAD_T    = 16;
  const PAD_B    = 50;  // more room for year labels
  const DOT_STEP = Math.max(44, Math.min(70, 900 / Math.max(data.length, 1)));
  const chartW   = PAD_L + PAD_R + data.length * DOT_STEP;

  const xOf    = (i: number) => PAD_L + i * DOT_STEP + DOT_STEP / 2;
  const yOfKm  = (v: number) => PAD_T + (1 - v / maxKm) * CHART_H;
  const yOfEl  = (v: number) => PAD_T + (1 - v / maxEl) * CHART_H;
  // Bars use full chart height with their own scale
  const yOfBrv = (v: number) => PAD_T + (1 - v / maxBrv) * CHART_H;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data.length) return;
    canvas.width  = chartW;
    canvas.height = CHART_H + PAD_T + PAD_B;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // ── Grid lines ──
    [0,1,2,3,4].forEach(g => {
      const yg = PAD_T + (g / 4) * CHART_H;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(PAD_L, yg); ctx.lineTo(chartW - PAD_R, yg); ctx.stroke();
    });

    // ── Left Y axis: KM ──
    if (showKm) {
      [0, 0.25, 0.5, 0.75, 1].forEach(f => {
        const v = Math.round(maxKm * (1 - f) / 100) * 100;
        const yg = PAD_T + f * CHART_H;
        ctx.fillStyle = '#06b6d4';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v), PAD_L - 6, yg + 4);
      });
    }

    // ── Right Y axis: Elevation ──
    if (showEl) {
      [0, 0.25, 0.5, 0.75, 1].forEach(f => {
        const v = Math.round(maxEl * (1 - f) / 1000) * 1000;
        const yg = PAD_T + f * CHART_H;
        ctx.fillStyle = '#f59e0b';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v), chartW - PAD_R + 6, yg + 4);
      });
    }

    // ── Brevets bars — drawn FIRST (behind lines), full height, own scale ──
    if (showBrv) {
      const barW = DOT_STEP * 0.5;
      data.forEach((d, i) => {
        const x   = xOf(i);
        const barH = (d.brv / maxBrv) * CHART_H;
        const y   = PAD_T + CHART_H - barH;
        // Gradient fill: more visible
        const grad = ctx.createLinearGradient(0, y, 0, PAD_T + CHART_H);
        grad.addColorStop(0,   'rgba(99,160,255,0.75)');
        grad.addColorStop(1,   'rgba(59,100,246,0.25)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x - barW / 2, y, barW, barH, 4);
        ctx.fill();
        // Count label on top of bar
        if (d.brv > 0) {
          ctx.fillStyle = 'rgba(160,200,255,0.9)';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(d.brv), x, y - 3);
        }
      });
    }

    // ── Helper: smooth bezier line + under-fill ──
    function drawLine(points: number[], color: string, fillAlpha: number) {
      if (points.length < 2) return;
      // Fill first
      if (fillAlpha > 0) {
        ctx.beginPath();
        ctx.moveTo(xOf(0), points[0]);
        for (let i = 1; i < points.length; i++) {
          const cx = (xOf(i - 1) + xOf(i)) / 2;
          ctx.bezierCurveTo(cx, points[i - 1], cx, points[i], xOf(i), points[i]);
        }
        ctx.lineTo(xOf(points.length - 1), PAD_T + CHART_H);
        ctx.lineTo(xOf(0), PAD_T + CHART_H);
        ctx.closePath();
        const g = ctx.createLinearGradient(0, PAD_T, 0, PAD_T + CHART_H);
        g.addColorStop(0, color + '55');
        g.addColorStop(1, color + '00');
        ctx.fillStyle = g;
        ctx.fill();
      }
      // Then line on top
      ctx.beginPath();
      ctx.moveTo(xOf(0), points[0]);
      for (let i = 1; i < points.length; i++) {
        const cx = (xOf(i - 1) + xOf(i)) / 2;
        ctx.bezierCurveTo(cx, points[i - 1], cx, points[i], xOf(i), points[i]);
      }
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
    }

    if (showEl) drawLine(data.map(d => yOfEl(d.el)), '#f59e0b', 0.18);
    if (showKm) drawLine(data.map(d => yOfKm(d.km)), '#06b6d4', 0.22);

    // ── Dots on lines ──
    data.forEach((d, i) => {
      const x = xOf(i);
      if (showKm) {
        ctx.beginPath(); ctx.arc(x, yOfKm(d.km), 4, 0, Math.PI * 2);
        ctx.fillStyle = '#06b6d4'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.stroke();
      }
      if (showEl) {
        ctx.beginPath(); ctx.arc(x, yOfEl(d.el), 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1; ctx.stroke();
      }
    });

    // ── Year labels — larger and brighter ──
    const labelStep = data.length > 20 ? 2 : 1;
    data.forEach((d, i) => {
      if (i % labelStep !== 0) return;
      ctx.save();
      ctx.translate(xOf(i), PAD_T + CHART_H + 14);
      ctx.rotate(-0.5);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d.year, 0, 0);
      ctx.restore();
    });

  }, [data, showKm, showEl, showBrv, maxKm, maxEl, maxBrv, chartW]);

  function handleMouseMove(ev: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current; if (!canvas || !data.length) return;
    const rect = canvas.getBoundingClientRect();
    const mx = (ev.clientX - rect.left) * (canvas.width / rect.width);
    const step = (canvas.width - PAD_L - PAD_R) / data.length;
    const idx = Math.round((mx - PAD_L - step/2) / step);
    if (idx >= 0 && idx < data.length) {
      setTooltip({ x: ev.clientX - rect.left, y: 10, ...data[idx] });
    } else setTooltip(null);
  }

  if (!data.length) return null;

  const ToggleBtn = ({ label, active, color, onClick }: {
    label: string; active: boolean; color: string; onClick: ()=>void;
  }) => (
    <button onClick={onClick} style={{
      display: 'flex', alignItems: 'center', gap: 6,
      background: active ? `${color}22` : 'rgba(255,255,255,0.05)',
      border: `1px solid ${active ? color : 'rgba(255,255,255,0.15)'}`,
      borderRadius: 20, padding: '6px 16px', cursor: 'pointer',
      fontSize: 13, fontWeight: 600, color: active ? color : 'rgba(255,255,255,0.5)',
      transition: 'all 0.18s',
    }}>
      <div style={{ width: 10, height: 3, borderRadius: 2, background: active ? color : 'rgba(255,255,255,0.2)' }} />
      {label}
    </button>
  );

  return (
    <div style={{
      background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 16, overflow: 'hidden', marginBottom: 24,
    }}>
      {/* Header */}
      <div style={{ background: 'rgba(13,59,94,0.9)', padding: '14px 20px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 20 }}>📊</span>
        <span style={{ color: '#fff', fontWeight: 700, fontSize: 17 }}>{t('historyAnalysisTitle')}</span>
      </div>

      {/* Toggle buttons */}
      <div style={{ display: 'flex', gap: 8, padding: '12px 16px', flexWrap: 'wrap' }}>
        <ToggleBtn label={t('toggleKm')}   active={showKm}  color="#06b6d4" onClick={()=>setShowKm(v=>!v)} />
        <ToggleBtn label={t('toggleElevation')}   active={showEl}  color="#f59e0b" onClick={()=>setShowEl(v=>!v)} />
        <ToggleBtn label={t('toggleBrevets')}  active={showBrv} color="#3b82f6" onClick={()=>setShowBrv(v=>!v)} />
      </div>

      {/* Chart */}
      <div style={{
        margin: '0 12px 12px', borderRadius: 12,
        background: 'rgba(10,22,40,0.9)',
        overflowX: 'auto', position: 'relative',
      }}>
        <canvas
          ref={canvasRef}
          style={{ display: 'block', cursor: 'crosshair' }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setTooltip(null)}
        />
        {tooltip && (
          <div style={{
            position: 'absolute', top: tooltip.y,
            left: Math.min(tooltip.x + 8, chartW - 130),
            background: '#0a1628', border: '1px solid rgba(6,182,212,0.5)',
            borderRadius: 8, padding: '6px 10px', pointerEvents: 'none', zIndex: 10,
          }}>
            <div style={{ color: '#06b6d4', fontSize: 12, fontWeight: 700, marginBottom: 3 }}>
              {tooltip.year}
            </div>
            {showKm  && <div style={{ color:'#06b6d4', fontSize:11 }}>🚲 {fmtNum(Math.round(tooltip.km), dateLocale)} km</div>}
            {showEl  && <div style={{ color:'#f59e0b', fontSize:11 }}>⛰️ {fmtNum(Math.round(tooltip.el), dateLocale)} m+</div>}
            {showBrv && <div style={{ color:'#3b82f6', fontSize:11 }}>🏅 {t('brevetsSuffix', { count: tooltip.brv })}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN EXPORT: FilteredProfile
// Renders everything below the header with club filtering applied
// ══════════════════════════════════════════════════════════════════════════════
export function FilteredProfile({ member }: { member: MemberProfile }) {
  const t = useTranslations('profileDashboard');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  const [activeClub, setActiveClub] = useState<Club>('ALL');
  const [pantheon, setPantheon] = useState<PantheonBrief | null>(null);

  useEffect(() => {
    fetch('/api/pantheon')
      .then(r => r.json())
      .then(d => setPantheon(d))
      .catch(() => setPantheon(null));
  }, []);

  function handleToggle(club: Club) {
    setActiveClub(prev => prev === club ? 'ALL' : club);
  }

  const filtered = useMemo(() => filterHistory(member.history, activeClub), [member.history, activeClub]);

  const km      = useMemo(() => totalKm(filtered),        [filtered]);
  const brevets = useMemo(() => totalBrevets(filtered),   [filtered]);
  const elev    = useMemo(() => totalElevation(filtered), [filtered]);
  const sr      = useMemo(() => srCount(filtered),        [filtered]);

  // Build a synthetic member-like object with filtered stats for ProfileSections
  const filteredMember = useMemo(() => ({
    ...member,
    totalKm:      km,
    totalBrevets: brevets,
    sreCount:     member.sreCount ?? 0,
    history:      filtered,
  }), [member, km, brevets, filtered]);

  const sortedYears = useMemo(() =>
    Object.keys(filtered).sort((a,b) => b.localeCompare(a)),
  [filtered]);

  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [jump, setJump] = useState<{ year: string; n: number } | null>(null);
  const closeInventory = useCallback(() => setInventoryOpen(false), []);
  const pickYear = useCallback((year: string) => {
    setInventoryOpen(false);
    setJump(prev => ({ year, n: (prev?.n ?? 0) + 1 }));
    requestAnimationFrame(() =>
      document.getElementById(`year-card-${year}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);

  return (
    <div>
      {/* Club filter toggles */}
      <ClubFilterBar member={member} active={activeClub} onToggle={handleToggle} />

      {/* Stats row — recalculates on filter */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
        <StatCard emoji="🚲" value={fmtNum(Math.round(km), dateLocale)}      label={t('toggleKm')}      unit="km"  color="#06b6d4" />
        <StatCard emoji="🏅" value={String(brevets)}              label={t('statBrevets')}          unit="BRV" color="#f59e0b" />
        <StatCard emoji="⛰️" value={fmtNum(Math.round(elev), dateLocale)}    label={t('toggleElevation')}      unit="m+"  color="#a78bfa" />
        <StatCard emoji="🏆" value={String(sr)}                   label={t('statSr')} unit="SR"  color="#f87171" />
      </div>

      {/* Επόμενος Στόχος — this year's SR progress + next medal + best-year chase */}
      <NextGoalCard member={filteredMember} activeClub={activeClub} />

      {/* Επιτεύγματα — medal images, always from full member stats */}
      <Epiteugmata member={filteredMember} />

      {/* Ορόσημα Διαδρομών — filtered */}
      <OrosimaDiadomon member={filteredMember} />

      {/* Ταξίδι πίσω στο Χρόνο — filtered */}
      <TaksidiXrono member={filteredMember} activeClub={activeClub} />

      {/* Cardiograph — filtered */}
      <ActivityCardiograph history={filtered} member={member} activeClub={activeClub} pantheon={pantheon} />

      {/* Fond de Culotte — always uses full unfiltered history (same as Flutter) */}
      <FondDeCulotteCard member={member} />

      {/* History analysis chart — filtered */}
      <HistoryAnalysis history={filtered} />

      {/* Year cards — filtered */}
      <div style={{
        background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 16, padding: '20px', marginBottom: 20,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '0 0 16px' }}>
          <h2 style={{ color: '#fff', fontWeight: 700, fontSize: 20, margin: 0, flex: 1 }}>
            {t('historyHeading', { count: sortedYears.length })}
          </h2>
          {brevets > 0 && (
            <button type="button" onClick={() => setInventoryOpen(true)}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 transition-colors hover:border-white/30 hover:text-white">
              ☰ {t('inventoryButton')}
            </button>
          )}
        </div>
        <ClubsProvider>
          {sortedYears.length === 0 ? (
            <p style={{ color: 'rgba(255,255,255,0.3)', fontSize: 13 }}>{t('noHistoryFound')}</p>
          ) : (
            sortedYears.map(year => (
              // A pick from the inventory remounts that card open.
              <div key={year === jump?.year ? `${year}-${jump.n}` : year} id={`year-card-${year}`}
                style={{ scrollMarginTop: 96 }}>
                <YearCard year={year} data={filtered[year]} defaultOpen={year === jump?.year} />
              </div>
            ))
          )}
        </ClubsProvider>
      </div>

      {inventoryOpen && (
        <BrevetInventory history={filtered} onClose={closeInventory} onPickYear={pickYear} />
      )}
    </div>
  );
}
