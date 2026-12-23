'use client';

// app/members/directory/page.tsx
// Full member registry, one directory per club (ΛΕ.ΠΟ.Τ.Ε. / H.A.R.), like the
// mobile app's MembersDirectoryPage: search (accents ignored, Greek or English
// names), letter bar, Gr/En names, sort by registry number, «Ενεργά» filter.
// Unlike /members (opt-in "Hall of Fame"), it lists every non-deleted member,
// so it is shown to signed-in users only.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter, Link } from '@/i18n/navigation';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import { useTranslations } from 'next-intl';
import type { DirectoryMember } from '@/app/api/member/directory/route';
import { RoleIcon } from '@/app/components/MemberRoleBadges';

type Club = 'lepote' | 'har';
type SortMode = 'name' | 'idAsc' | 'idDesc';

const LEPOTE_LOGO = '/logos/650000.png';
const HAR_LOGO = '/logos/659999.png';
const LEPOTE_COLOR = '#64B5F6';
const HAR_COLOR = '#CE93D8';

const GREEK_ALPHABET = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ'.split('');
const LATIN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
// Greek mode: surnames written in Latin letters are grouped after Ω.
const LATIN_GROUP = 'A–Z';
const PAGE_CHUNK = 150;

// ΛΕ.ΠΟ.Τ.Ε. requires insurance to ride, so an uninsured member is inactive
// there; H.A.R. does not (same rule as the app's Member.isActiveIn).
const isActive = (m: DirectoryMember, club: Club) => (club === 'lepote' ? m.ins : true);
const inClub = (m: DirectoryMember, club: Club) => (club === 'lepote' ? m.lep : m.har) !== '';

const stripAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');
const fold = (s: string) => stripAccents(s).toLowerCase().replace(/ς/g, 'σ');
const isGreekChar = (c: string) => {
  const u = c.charCodeAt(0);
  return u >= 0x0370 && u <= 0x03ff;
};

function regNo(m: DirectoryMember, club: Club) {
  return club === 'lepote' ? m.lepNo || m.lep : m.harNo || m.har;
}
const regNum = (m: DirectoryMember, club: Club) =>
  parseInt(regNo(m, club).replace(/\D/g, ''), 10) || 0;

function groupKey(m: DirectoryMember, greek: boolean) {
  const name = stripAccents(greek ? m.ln : m.lnEn).toUpperCase().trim();
  if (!name) return '#';
  const c = name[0];
  if (greek && !isGreekChar(c)) return LATIN_GROUP;
  return c;
}

function sortKey(m: DirectoryMember, greek: boolean) {
  const prefix = greek ? (groupKey(m, true) === LATIN_GROUP ? '1' : '0') : '';
  return `${prefix}${fold(greek ? m.ln : m.lnEn)} ${fold(greek ? m.fn : m.fnEn)}`;
}

// ── Icons ────────────────────────────────────────────────────────────
function ShieldIcon({ ok, className }: { ok: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z"
        stroke="currentColor" strokeWidth="2" strokeLinejoin="round"
        fill={ok ? 'currentColor' : 'none'} fillOpacity={ok ? 0.25 : 0} />
      {ok
        ? <path d="M8.5 12l2.5 2.5 4.5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        : <path d="M9.5 9.5l5 5M14.5 9.5l-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}

// ♂ / ♀ on a white circle, as in the app (shape carries the meaning).
function GenderMark({ g }: { g: 'M' | 'F' }) {
  return (
    <span className="w-4 h-4 rounded-full bg-white flex items-center justify-center text-[12px] font-black leading-none"
      style={{ color: g === 'F' ? '#E91E8C' : '#1565C0' }} aria-hidden>
      {g === 'F' ? '♀' : '♂'}
    </span>
  );
}

function IdChip({ label, color, primary }: { label: string; color: string; primary: boolean }) {
  return (
    <span className="px-[7px] py-px rounded-[7px] border text-[11px] whitespace-nowrap"
      style={primary
        ? { backgroundColor: `${color}46`, borderColor: `${color}e6`, color: '#fff', fontWeight: 700 }
        : { borderColor: `${color}6e`, color, fontWeight: 500 }}>
      {label}
    </span>
  );
}

// ── Member row ───────────────────────────────────────────────────────
function MemberRow({ m, club, greek }: { m: DirectoryMember; club: Club; greek: boolean }) {
  const t = useTranslations('memberDirectory');
  const tr = useTranslations('memberRoles');
  const hasL = m.lep !== '';
  const hasH = m.har !== '';
  const logo = hasL && hasH ? 22 : 30;
  const name = greek ? `${m.ln} ${m.fn}` : `${m.lnEn || m.ln} ${m.fnEn || m.fn}`;
  const lepChip = hasL && <IdChip key="l" label={`ΛΕ.ΠΟ.Τ.Ε. ${m.lepNo || m.lep}`} color={LEPOTE_COLOR} primary={club === 'lepote'} />;
  const harChip = hasH && <IdChip key="h" label={`H.A.R. ${m.harNo || m.har}`} color={HAR_COLOR} primary={club === 'har'} />;

  return (
    <Link href={`/members/${encodeURIComponent(m.id)}`}
      className="flex items-center gap-2.5 bg-white/[0.06] hover:bg-white/[0.11] rounded-[14px] pl-3 pr-2 py-2
        transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
      <div className="w-[34px] shrink-0 flex flex-col items-center gap-[3px]">
        {hasL && <img src={LEPOTE_LOGO} alt="ΛΕ.ΠΟ.Τ.Ε." width={logo} height={logo} className="object-contain" />}
        {hasH && <img src={HAR_LOGO} alt="H.A.R." width={logo} height={logo} className="object-contain" />}
      </div>

      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 min-w-0">
          <span className="text-white text-sm font-bold truncate">{name}</span>
          {/* App: heart for a supporter, else the bug for a tester. */}
          {m.sup ? <RoleIcon kind="supporter" label={tr('supporterShort')} className="shrink-0" />
            : m.tst ? <RoleIcon kind="tester" label={tr('testerShort')} className="shrink-0" /> : null}
        </p>
        {m.father && (
          <p className="text-white/50 text-[11px] truncate">{t('fatherName', { name: m.father })}</p>
        )}
        <div className="flex flex-wrap gap-1.5 mt-1">
          {club === 'lepote' ? [lepChip, harChip] : [harChip, lepChip]}
        </div>
      </div>

      <div className="w-12 shrink-0 flex flex-col items-center gap-[3px]"
        title={m.ins ? t('insured') : t('notInsured')}>
        {m.g && <GenderMark g={m.g} />}
        <ShieldIcon ok={m.ins} className={`w-5 h-5 ${m.ins ? 'text-[#66BB6A]' : 'text-[#EF5350]'}`} />
        <span className={`text-[9px] font-bold leading-none ${m.ins ? 'text-[#66BB6A]' : 'text-[#EF5350]'}`}>
          {m.ins ? t('insuredShort') : t('notInsuredShort')}
        </span>
      </div>
    </Link>
  );
}

// ── Club tab (the app's directory cards) ─────────────────────────────
function ClubTab({ club, selected, total, active, onClick }: {
  club: Club; selected: boolean; total: number; active: number; onClick: () => void;
}) {
  const t = useTranslations('memberDirectory');
  return (
    <button onClick={onClick} aria-pressed={selected}
      className={`flex-1 min-w-0 flex items-center gap-3 rounded-2xl border px-3 sm:px-4 py-3 text-left transition-all ${
        selected
          ? 'bg-white/10 border-cyan-400/70 shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
          : 'bg-white/[0.04] border-white/15 hover:bg-white/[0.08]'
      }`}>
      <img src={club === 'lepote' ? LEPOTE_LOGO : HAR_LOGO} alt="" width={40} height={40}
        className="w-9 h-9 sm:w-10 sm:h-10 object-contain shrink-0" />
      <span className="min-w-0">
        <span className="block text-white font-bold text-sm sm:text-[15px] truncate">
          {club === 'lepote' ? t('dirLepote') : t('dirHar')}
        </span>
        <span className="block text-white/50 text-xs">{t('registeredCount', { count: total })}</span>
        <span className="block text-green-400 text-xs">{t('activeCount', { count: active })}</span>
      </span>
    </button>
  );
}

// ── Main page ────────────────────────────────────────────────────────
export default function MemberDirectoryPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const enabled = usePageEnabled('memberDirectory');
  const t = useTranslations('memberDirectory');

  const [all, setAll] = useState<DirectoryMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [club, setClub] = useState<Club>('lepote');
  const [query, setQuery] = useState('');
  const [greek, setGreek] = useState(true);
  const [letter, setLetter] = useState<string | null>(null);
  const [sort, setSort] = useState<SortMode>('name');
  const [activeOnly, setActiveOnly] = useState(false);
  const [paging, setPaging] = useState<{ list: DirectoryMember[] | null; n: number }>({ list: null, n: PAGE_CHUNK });
  const sentinel = useRef<HTMLDivElement | null>(null);

  // ── Auth guard ───────────────────────────────────────────────────
  useEffect(() => {
    if (status === 'loading') return;
    if (!session) router.replace('/login');
  }, [session, status, router]);

  // ── Load the registry once ───────────────────────────────────────
  useEffect(() => {
    if (!session) return;
    let alive = true;
    fetch('/api/member/directory')
      .then(async res => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Load failed');
        if (alive) setAll(json.members as DirectoryMember[]);
      })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Error'); });
    return () => { alive = false; };
  }, [session]);

  const counts = useMemo(() => {
    const c = { lepote: { total: 0, active: 0 }, har: { total: 0, active: 0 } };
    for (const m of all ?? []) {
      for (const k of ['lepote', 'har'] as const) {
        if (!inClub(m, k)) continue;
        c[k].total++;
        if (isActive(m, k)) c[k].active++;
      }
    }
    return c;
  }, [all]);

  // Members of this club, with their search keys (computed once per list).
  const clubMembers = useMemo(() => (all ?? [])
    .filter(m => inClub(m, club))
    .map(m => ({
      m,
      search: fold(`${m.ln} ${m.fn}|${m.fn} ${m.ln}|${m.lnEn} ${m.fnEn}|${m.fnEn} ${m.lnEn}`),
      reg: regNo(m, club).replace(/\D/g, ''),
    })), [all, club]);

  const availableLetters = useMemo(
    () => new Set(clubMembers.map(x => groupKey(x.m, greek))), [clubMembers, greek]);

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    const digits = /^\d+$/.test(q);
    let list = clubMembers.filter(x => {
      if (activeOnly && !isActive(x.m, club)) return false;
      if (q) return digits ? x.reg.startsWith(q) : x.search.includes(q);
      if (letter) return groupKey(x.m, greek) === letter;
      return true;
    }).map(x => x.m);

    if (sort === 'name') {
      const keyed = list.map(m => [sortKey(m, greek), m] as const);
      keyed.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      list = keyed.map(k => k[1]);
    } else {
      const dir = sort === 'idAsc' ? 1 : -1;
      list = [...list].sort((a, b) => (regNum(a, club) - regNum(b, club)) * dir);
    }
    return list;
  }, [clubMembers, query, letter, greek, sort, activeOnly, club]);

  // Rows rendered so far; back to the first chunk whenever the list changes.
  const shown = paging.list === filtered ? paging.n : PAGE_CHUNK;

  // Render more rows as the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting) setPaging({ list: filtered, n: shown + PAGE_CHUNK });
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [filtered, shown]);

  // ── Guards (after all hooks) ─────────────────────────────────────
  if (status === 'loading' || enabled === null) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!session) return null;
  if (enabled === false) return <ComingSoon label={t('comingSoonLabel')} />;

  const letters = greek ? [...GREEK_ALPHABET, LATIN_GROUP] : LATIN_ALPHABET;
  const visible = filtered.slice(0, shown);

  function pickClub(c: Club) {
    if (c === club) return;
    setClub(c);
    setLetter(null);
    setQuery('');
    setSort('name');
    setActiveOnly(false);
  }

  function cycleSort() {
    setLetter(null);
    setSort(s => (s === 'name' ? 'idAsc' : s === 'idAsc' ? 'idDesc' : 'name'));
  }

  // Rows with letter headers (no headers when sorted by number).
  const rows: React.ReactNode[] = [];
  let lastGroup: string | null = null;
  for (const m of visible) {
    if (sort === 'name') {
      const g = groupKey(m, greek);
      if (g !== lastGroup) {
        lastGroup = g;
        rows.push(
          <div key={`h-${g}`} className="flex items-center gap-2.5 pt-3 pb-1">
            <span className="min-w-8 h-8 px-1.5 rounded-lg bg-white/10 text-white font-bold flex items-center justify-center">{g}</span>
            <span className="flex-1 h-px bg-white/15" />
          </div>,
        );
      }
    }
    rows.push(<MemberRow key={m.id} m={m} club={club} greek={greek} />);
  }

  const chip = 'flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-[11px] transition-colors';

  return (
    <div className="min-h-screen bg-[#0A1628] px-4 sm:px-6 py-10">
      <div className="max-w-3xl mx-auto">

        <div className="mb-6">
          <h1 className="text-3xl font-bold text-white mb-2">{t('heading')}</h1>
          <p className="text-white/40 text-sm">{t('subheading')}</p>
        </div>

        {/* Club directories */}
        <div className="flex gap-2.5 mb-4">
          <ClubTab club="lepote" selected={club === 'lepote'} total={counts.lepote.total}
            active={counts.lepote.active} onClick={() => pickClub('lepote')} />
          <ClubTab club="har" selected={club === 'har'} total={counts.har.total}
            active={counts.har.active} onClick={() => pickClub('har')} />
        </div>

        {/* Search */}
        <div className="relative mb-2">
          <svg viewBox="0 0 24 24" className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" fill="none" aria-hidden>
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
            <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={e => { setQuery(e.target.value); if (e.target.value) setLetter(null); }}
            placeholder={t('searchPlaceholder')}
            className="w-full bg-white/[0.08] text-white placeholder-white/40 rounded-2xl pl-10 pr-10 py-3 text-sm
              border border-transparent focus:outline-none focus:border-cyan-500/50"
          />
          {query && (
            <button onClick={() => setQuery('')} aria-label={t('clearSearch')}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-white/50 hover:text-white">
              ✕
            </button>
          )}
        </div>

        {/* Letter bar */}
        {!query && (
          <div className="flex gap-1.5 overflow-x-auto py-1.5 mb-1 [scrollbar-width:thin]">
            {letters.map(l => {
              const available = availableLetters.has(l);
              const selected = letter === l;
              return (
                <button key={l} disabled={!available}
                  onClick={() => { setLetter(selected ? null : l); if (sort !== 'name') setSort('name'); }}
                  aria-pressed={selected}
                  className={`shrink-0 h-9 rounded-lg font-bold flex items-center justify-center transition-colors ${
                    l.length > 1 ? 'px-2 text-sm' : 'w-8 text-base'
                  } ${
                    selected ? 'bg-white/30 border border-white/70 text-white'
                    : available ? 'bg-white/[0.06] border border-white/15 text-white/90 hover:bg-white/15'
                    : 'text-white/20 font-normal cursor-default'
                  }`}>
                  {l}
                </button>
              );
            })}
          </div>
        )}

        {/* Count + filters */}
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="text-white/50 text-xs mr-auto">{t('count', { n: filtered.length })}</span>

          <button onClick={cycleSort} className={`${chip} ${
            sort !== 'name' ? 'bg-cyan-400/15 border-cyan-400 text-cyan-300 font-bold' : 'bg-white/5 border-white/25 text-white/60 hover:text-white'
          }`} title={t('sortIdTitle')}>
            <span aria-hidden>{sort === 'idAsc' ? '↑' : sort === 'idDesc' ? '↓' : '#'}</span>
            {t('sortId')}
          </button>

          <button onClick={() => setActiveOnly(a => !a)} aria-pressed={activeOnly} className={`${chip} ${
            activeOnly ? 'bg-green-500/15 border-green-500 text-green-400 font-bold' : 'bg-white/5 border-white/25 text-white/60 hover:text-white'
          }`} title={club === 'lepote' ? t('activeTitleLepote') : undefined}>
            <ShieldIcon ok={activeOnly} className="w-3 h-3" />
            {t('activeFilter')}
          </button>

          <button onClick={() => { setGreek(g => !g); setLetter(null); }}
            className={`${chip} border-white/40 text-white font-bold ${greek ? 'bg-blue-900/40' : 'bg-indigo-900/40'}`}
            title={t('namesToggleTitle')}>
            <span aria-hidden>{greek ? '🇬🇷' : '🇬🇧'}</span> {greek ? 'Gr' : 'En'} <span className="text-white/50" aria-hidden>⇄</span>
          </button>
        </div>

        {error && <p className="text-red-400 text-sm my-4">{error}</p>}

        {!all && !error ? (
          <div className="flex justify-center py-24">
            <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : all && filtered.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4 opacity-40">🔍</div>
            <p className="text-white/50">{query ? t('noneFoundFor', { q: query }) : t('noneFound')}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {rows}
            {shown < filtered.length && <div ref={sentinel} className="h-10" />}
          </div>
        )}

      </div>
    </div>
  );
}
