'use client';

// Compact inventory of a rider's brevets, ported from the app's
// brevet_inventory_sheet.dart: one line per brevet (date · name · km) with a
// search box, so a long history answers "have I ever ridden X?" at a glance.
// Two views: by year (newest first) and by name (A–Z, with how many times and
// in which years). Picking a year closes the dialog and opens that year's card.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

interface InvSourceEvent { n: string; d: number | string; dt: string; t?: string; acp?: string; har?: string }
interface InvSourceYear { events: InvSourceEvent[] }

interface InvEvent {
  year: string;
  name: string;
  dist: number;
  date: string;
  sort: number;
  acp: boolean;
  har: boolean;
  hbs: boolean;
  key: string; // accent-stripped upper name, for search + grouping
}

const MONTHS: [string, number][] = [
  ['Ιαν', 1], ['Φεβ', 2], ['Μαρ', 3], ['Απρ', 4], ['Μαΐ', 5], ['Μαϊ', 5], ['Μάϊ', 5], ['Μάι', 5], ['Μαι', 5],
  ['Ιουν', 6], ['Ιουλ', 7], ['Αυγ', 8], ['Σεπ', 9], ['Οκτ', 10], ['Νοε', 11], ['Δεκ', 12],
];

/** "12 Μαΐ 2024" or an ISO date → [yyyymmdd, "12/05"]; 0 / "" when unparseable. */
function parseDate(raw: string): [number, string] {
  if (!raw || raw === 'null') return [0, ''];
  let y = 0, m = 0, d = 0;
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  } else {
    y = +(raw.match(/\d{4}/)?.[0] ?? 0);
    m = MONTHS.find(([k]) => raw.includes(k))?.[1] ?? 0;
    d = [...raw.matchAll(/(?<!\d)(\d{1,2})(?!\d)/g)].map((x) => +x[1]).find((v) => v >= 1 && v <= 31) ?? 0;
  }
  const short = d && m ? `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}` : '';
  return [y * 10000 + m * 100 + d, short];
}

function searchKey(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

const validated = (v?: string) => {
  const s = (v ?? '').toString().trim();
  return s !== '' && s !== 'self';
};

/** Same scale as the app's OrganizerUtils.getDistColor. */
function distColor(d: number): string {
  if (d <= 200) return '#EFC405';
  if (d <= 300) return '#43A047';
  if (d <= 400) return '#7B1FA2';
  if (d <= 600) return '#ED7803';
  if (d <= 1000) return '#5C2D91';
  if (d <= 1200) return '#FC0202';
  return '#F5A0A0';
}

function ClubTag({ text, color }: { text: string; color: string }) {
  return (
    <span className="ml-1 rounded border px-1 text-[9px] font-bold leading-[14px]"
      style={{ color, borderColor: `${color}A0` }}>
      {text}
    </span>
  );
}

export default function BrevetInventory({ history, onClose, onPickYear }: {
  history: Record<string, InvSourceYear>;
  onClose: () => void;
  onPickYear: (year: string) => void;
}) {
  const t = useTranslations('profileDashboard');
  const [query, setQuery] = useState('');
  const [byName, setByName] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const all = useMemo(() => {
    const list: InvEvent[] = [];
    for (const [year, y] of Object.entries(history)) {
      for (const e of y.events ?? []) {
        const name = (e.n ?? '').trim();
        const [sort, date] = parseDate(e.dt ?? '');
        list.push({
          year, name, date, sort,
          dist: parseFloat(String(e.d)) || 0,
          acp: validated(e.acp),
          har: validated(e.har),
          hbs: (e.t ?? '').trim().toUpperCase() === 'HBS',
          key: searchKey(name),
        });
      }
    }
    return list.sort((a, b) => b.year.localeCompare(a.year) || b.sort - a.sort);
  }, [history]);

  const items = useMemo(() => {
    const q = searchKey(query.trim());
    return q ? all.filter((e) => e.key.includes(q) || e.year.includes(q)) : all;
  }, [all, query]);

  // Esc closes; the page behind doesn't scroll while the dialog is open.
  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const yearCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of items) m.set(e.year, (m.get(e.year) ?? 0) + 1);
    return m;
  }, [items]);

  const groups = useMemo(() => {
    if (!byName) return [];
    const m = new Map<string, InvEvent[]>();
    for (const e of items) {
      const g = m.get(e.key);
      if (g) g.push(e); else m.set(e.key, [e]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, 'el')).map(([, list]) => list);
  }, [items, byName]);

  const chip = (label: string, selected: boolean, onClick: () => void) => (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className={`rounded-full border px-3 py-1 text-xs transition-colors ${
        selected ? 'border-[#C2185B] bg-[#C2185B] font-bold text-white'
          : 'border-white/20 bg-white/5 text-white/70 hover:text-white'}`}>
      {label}
    </button>
  );

  const rows: React.ReactNode[] = [];
  if (!byName) {
    let current = '';
    items.forEach((e, i) => {
      if (e.year !== current) {
        current = e.year;
        rows.push(
          <button key={`y${e.year}`} type="button" onClick={() => onPickYear(e.year)}
            className="flex w-full items-center gap-2 px-1 pb-1 pt-3 text-left">
            <span className="text-sm font-bold text-yellow-300">{e.year}</span>
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] text-white/50">{yearCounts.get(e.year)}</span>
            <span className="text-white/40" aria-hidden>›</span>
          </button>,
        );
      }
      rows.push(
        <button key={i} type="button" onClick={() => onPickYear(e.year)}
          className="flex w-full items-center rounded-lg px-1 py-1.5 text-left hover:bg-white/5">
          <span className="w-11 shrink-0 text-[11px] tabular-nums text-white/50">{e.date}</span>
          <span className="mr-2 h-2 w-2 shrink-0 rounded-full" style={{ background: distColor(e.dist) }} />
          <span className="min-w-0 flex-1 text-[13px] text-white">{e.name}</span>
          <span className="ml-1.5 shrink-0 text-xs font-semibold tabular-nums text-white/70">{e.dist} km</span>
          {e.acp && <ClubTag text="ACP" color="#64B5F6" />}
          {e.har && <ClubTag text="HAR" color="#FFB74D" />}
          {e.hbs && <ClubTag text="HBS" color="#B5C26A" />}
        </button>,
      );
    });
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-6"
      onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="inv-title"
        className="flex h-[85vh] w-full max-w-lg flex-col rounded-t-3xl border border-white/10 bg-[#0D1B2A] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 pb-2 pt-4">
          <span aria-hidden className="text-white">☰</span>
          <h2 id="inv-title" className="flex-1 text-[15px] font-bold text-white">{t('inventoryTitle')}</h2>
          <span className="text-xs text-white/60">{t('inventoryCount', { count: items.length })}</span>
          <button type="button" onClick={onClose} aria-label={t('inventoryClose')}
            className="ml-2 rounded-full px-2 text-lg leading-none text-white/50 hover:text-white">×</button>
        </div>
        <div className="px-4">
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-white/50">⌕</span>
            <input ref={inputRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder={t('inventorySearchHint')} aria-label={t('inventorySearchHint')}
              className="w-full rounded-xl bg-white/5 py-2 pl-8 pr-3 text-sm text-white placeholder:text-white/40 outline-none focus:ring-1 focus:ring-white/30" />
          </div>
          <div className="mt-2 flex gap-2">
            {chip(t('inventoryByYear'), !byName, () => setByName(false))}
            {chip(t('inventoryByName'), byName, () => setByName(true))}
          </div>
        </div>
        <div className="mt-1 flex-1 overflow-y-auto px-3 pb-6">
          {items.length === 0 ? (
            <p className="mt-10 text-center text-[13px] text-white/50">{t('inventoryNoMatch')}</p>
          ) : !byName ? rows : groups.map((list) => (
            <div key={list[0].key} className="my-1.5 rounded-xl bg-white/[0.03] px-2.5 py-2">
              <div className="flex items-center">
                <span className="flex-1 text-[13px] font-bold text-white">{list[0].name}</span>
                {list.length > 1 && (
                  <span className="rounded-full bg-[#C2185B] px-2 text-[11px] font-bold text-white">×{list.length}</span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {list.map((e, i) => (
                  <button key={i} type="button" onClick={() => onPickYear(e.year)}
                    className="rounded-lg border px-1.5 py-0.5 text-[11px] tabular-nums text-white/70 hover:text-white"
                    style={{ borderColor: `${distColor(e.dist)}B4` }}>
                    {e.year} · {e.dist} km
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
