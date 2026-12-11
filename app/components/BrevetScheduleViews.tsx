'use client';

// app/components/BrevetScheduleViews.tsx
// The two alternative /brevets views ported from the Flutter app
// (brevet_list_screen.dart, commits 8f8c6ce + 4a0ac97):
//   • CompactBrevetList — rows grouped by week (Mon–Sun) with sticky headers
//   • BrevetCalendar    — month grid; the picked week's rows listed below it
// plus the 3-segment ViewSwitch (cards | compact | calendar).

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  type ScheduleBrevet, BADGE_TEXT, badgeColor, dayKey, isCompleted, isHbs,
  isLiveNow, mondayOf, sameDay, startOfDay, timeHHmm, weekSpan, weekdayShort,
} from '@/app/lib/brevetSchedule';

export type BrevetView = 'cards' | 'compact' | 'calendar';
export const BREVET_VIEWS: readonly BrevetView[] = ['cards', 'compact', 'calendar'];

// Height of the sticky site <Nav> (py-4 + 48px logo), so week headers stick under it.
const NAV_OFFSET = 80;

interface StarProps {
  canStar: boolean;
  isStarred: (id: string) => boolean;
  onToggleStar: (id: string) => void;
}

// ── View switch ───────────────────────────────────────────────────────
const VIEW_ICONS: Record<BrevetView, React.ReactNode> = {
  cards: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden>
      <rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" />
      <rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" />
    </svg>
  ),
  compact: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden>
      <rect x="3" y="4" width="18" height="3" rx="1" /><rect x="3" y="10.5" width="18" height="3" rx="1" />
      <rect x="3" y="17" width="18" height="3" rx="1" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  ),
};

export function ViewSwitch({ value, onChange }: { value: BrevetView; onChange: (v: BrevetView) => void }) {
  const t = useTranslations('brevets');
  const label: Record<BrevetView, string> = {
    cards: t('viewCards'), compact: t('viewCompact'), calendar: t('viewCalendar'),
  };
  return (
    <div
      role="radiogroup"
      className="inline-flex p-px rounded-lg border"
      style={{ background: '#0A1628', borderColor: '#12385E' }}
    >
      {BREVET_VIEWS.map((v) => {
        const on = v === value;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label[v]}
            title={label[v]}
            onClick={() => onChange(v)}
            className={`w-[34px] h-[30px] flex items-center justify-center rounded-[7px] transition-colors
              ${on ? 'text-white' : 'text-white/50 hover:text-white'}`}
            style={on ? { background: '#0077B6' } : undefined}
          >
            {VIEW_ICONS[v]}
          </button>
        );
      })}
    </div>
  );
}

// ── Shared pieces ─────────────────────────────────────────────────────
function WeekHeader({ first, last, count, past, locale, sticky }: {
  first: Date; last: Date; count: number; past: boolean; locale: string; sticky: boolean;
}) {
  return (
    <div
      className={`${sticky ? 'sticky z-10' : ''} px-3.5 pt-2.5 pb-1.5`}
      style={{ background: '#0A1628', top: sticky ? NAV_OFFSET : undefined }}
    >
      <div className="flex items-baseline gap-3 pb-1 border-b" style={{ borderColor: '#12385E' }}>
        <span className={`flex-1 truncate text-[13px] font-bold tracking-wide ${past ? 'text-white/40' : 'text-white'}`}>
          {weekSpan(first, last, locale)}
        </span>
        <span className="text-xs text-white/40">{count} {count === 1 ? 'brevet' : 'brevets'}</span>
      </div>
    </div>
  );
}

function CompactRow({ b, showDay, locale, canStar, isStarred, onToggleStar }: {
  b: ScheduleBrevet; showDay: boolean; locale: string;
} & StarProps) {
  const t = useTranslations('brevets');
  const start = new Date(b.date);
  const live = isLiveNow(b);
  const done = isCompleted(b);
  const starred = isStarred(b.id);
  const sub = [b.start.trim(), timeHHmm(start), isHbs(b.type) ? 'HBS' : '']
    .filter(Boolean).join(' · ');

  return (
    <div className={`flex items-center h-12 pr-1 ${done ? 'opacity-[0.45]' : ''}`}>
      <Link
        href={`/brevets/${b.id}`}
        className="flex items-center flex-1 min-w-0 h-full rounded-lg no-underline hover:bg-white/5 transition-colors"
      >
        <div className="w-[38px] flex-shrink-0 flex flex-col items-center justify-center">
          {showDay && (
            <>
              <span className="text-[10px] font-semibold tracking-wider text-white/55 leading-none">
                {weekdayShort(start, locale)}
              </span>
              <span className="text-[17px] font-extrabold text-white leading-tight">{start.getDate()}</span>
            </>
          )}
        </div>
        <span
          className="ml-1.5 w-11 h-[22px] flex-shrink-0 rounded-md flex items-center justify-center
            text-xs font-extrabold tabular-nums"
          style={{ background: badgeColor(b), color: BADGE_TEXT }}
        >
          {b.distance}
        </span>
        <div className="ml-2.5 min-w-0 flex-1">
          <div className="flex items-center gap-[5px]">
            {live && <span className="w-[7px] h-[7px] rounded-full bg-red-500 flex-shrink-0" aria-hidden />}
            <span className="truncate text-sm font-semibold text-white">{b.title}</span>
          </div>
          <div className="truncate text-xs text-white/55">{sub}</div>
        </div>
      </Link>
      {canStar && (
        <button
          type="button"
          onClick={() => onToggleStar(b.id)}
          aria-label={starred ? t('starRemove') : t('starAdd')}
          aria-pressed={starred}
          className={`w-9 h-9 flex-shrink-0 flex items-center justify-center text-[22px] leading-none
            ${starred ? 'text-amber-400' : 'text-white/55 hover:text-white'}`}
        >
          {starred ? '★' : '☆'}
        </button>
      )}
    </div>
  );
}

function RowPanel({ items, locale, star }: { items: ScheduleBrevet[]; locale: string; star: StarProps }) {
  return (
    <div className="mx-2 mt-0.5 mb-2 py-1 rounded-xl" style={{ background: '#13294A' }}>
      {items.map((b, i) => (
        <CompactRow
          key={b.id}
          b={b}
          locale={locale}
          // Day column only on the first row of each day.
          showDay={i === 0 || !sameDay(new Date(items[i - 1].date), new Date(b.date))}
          {...star}
        />
      ))}
    </div>
  );
}

// ── Compact list ──────────────────────────────────────────────────────
export function CompactBrevetList({ brevets, locale, ...star }: {
  brevets: ScheduleBrevet[]; locale: string;
} & StarProps) {
  // brevets arrive date-sorted; split into Mon–Sun weeks.
  const groups: ScheduleBrevet[][] = [];
  let monday = '';
  for (const b of brevets) {
    if (!b.date) continue;
    const key = dayKey(mondayOf(new Date(b.date)));
    if (key !== monday) { groups.push([]); monday = key; }
    groups[groups.length - 1].push(b);
  }

  return (
    <div className="-mx-2 pb-5">
      {groups.map((g) => (
        <section key={g[0].id}>
          <WeekHeader
            first={new Date(g[0].date)}
            last={new Date(g[g.length - 1].date)}
            count={g.length}
            past={g.every((b) => isCompleted(b))}
            locale={locale}
            sticky
          />
          <RowPanel items={g} locale={locale} star={star} />
        </section>
      ))}
    </div>
  );
}

// ── Month calendar ────────────────────────────────────────────────────
function DayChip({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="w-5 h-3 sm:w-[26px] sm:h-[15px] rounded-[3px] flex items-center justify-center
        text-[8px] sm:text-[10px] font-extrabold leading-none tabular-nums overflow-hidden"
      style={{ background: color, color: BADGE_TEXT }}
    >
      {label}
    </span>
  );
}

export function BrevetCalendar({
  season, year, month, selectedWeek, onSelectWeek, onShift, canPrev, canNext, locale, footer, ...star
}: {
  season: ScheduleBrevet[];         // the year's brevets, every filter but month / «Έως»
  year: number;
  month: number;                    // 1–12
  selectedWeek: string | null;      // dayKey of the picked week's Monday
  onSelectWeek: (key: string) => void;
  onShift: (delta: 1 | -1) => void;
  canPrev: boolean;
  canNext: boolean;
  locale: string;
  footer?: React.ReactNode;         // under the grid (the «Πλάνο SR» strip)
} & StarProps) {
  const t = useTranslations('brevets');
  const touchX = useRef<number | null>(null);

  const first = new Date(year, month - 1, 1);
  const last = new Date(year, month, 0);
  const today = startOfDay(new Date());

  const byDay = new Map<number, ScheduleBrevet[]>();
  for (const b of season) {
    const d = new Date(b.date);
    if (d.getFullYear() === year && d.getMonth() === month - 1) {
      const list = byDay.get(d.getDate()) ?? [];
      list.push(b);
      byDay.set(d.getDate(), list);
    }
  }

  // Grid rows: Mondays from the week of the 1st to the week of the last day.
  const weeks: Date[] = [];
  for (let w = mondayOf(first); w <= last; w = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7)) {
    weeks.push(w);
  }

  // Picked week: kept while it is on this grid; otherwise today's week (if
  // today is in this month), else the week of the month's first brevet day.
  let sel = weeks.find((w) => dayKey(w) === selectedWeek);
  if (!sel) {
    if (today.getFullYear() === year && today.getMonth() === month - 1) {
      sel = mondayOf(today);
    } else {
      const firstDay = byDay.size ? Math.min(...byDay.keys()) : 1;
      sel = mondayOf(new Date(year, month - 1, firstDay));
    }
  }
  const selEnd = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 7);
  const weekBrevets = season.filter((b) => {
    const d = new Date(b.date);
    return d >= sel && d < selEnd;
  });

  const monthTitle = (() => {
    const s = first.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  })();
  // Weekday initials, Monday first (1 Jan 2024 was a Monday).
  const initials = Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' }));

  const navBtn = (delta: 1 | -1, enabled: boolean) => (
    <button
      type="button"
      onClick={() => onShift(delta)}
      disabled={!enabled}
      aria-label={delta < 0 ? t('calPrevMonth') : t('calNextMonth')}
      className="w-9 h-9 rounded-lg flex items-center justify-center text-2xl leading-none
        text-white/70 hover:text-white hover:bg-white/5 disabled:opacity-25 disabled:hover:bg-transparent"
    >
      {delta < 0 ? '‹' : '›'}
    </button>
  );

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      {/* Grid */}
      <div
        className="select-none"
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (dx < -60 && canNext) onShift(1);
          if (dx > 60 && canPrev) onShift(-1);
        }}
      >
        <div className="flex items-center justify-between mb-1">
          {navBtn(-1, canPrev)}
          <span className="text-white font-bold text-base">{monthTitle}</span>
          {navBtn(1, canNext)}
        </div>
        <div className="grid grid-cols-7 px-[3.5px] mb-1">
          {initials.map((d, i) => (
            <span
              key={i}
              className="text-center text-[11px] font-bold"
              style={{ color: i >= 5 ? '#4FC3F7' : 'rgba(255,255,255,0.55)' }}
            >
              {d}
            </span>
          ))}
        </div>
        {weeks.map((w) => {
          const selected = dayKey(w) === dayKey(sel);
          return (
            <button
              key={dayKey(w)}
              type="button"
              onClick={() => onSelectWeek(dayKey(w))}
              aria-pressed={selected}
              aria-label={weekSpan(w, new Date(w.getFullYear(), w.getMonth(), w.getDate() + 6), locale)}
              className="grid grid-cols-7 w-full mb-[3px] p-0.5 rounded-[9px] border-[1.5px] text-left"
              style={{
                background: selected ? 'rgba(79,195,247,0.13)' : 'transparent',
                borderColor: selected ? '#4FC3F7' : 'transparent',
              }}
            >
              {Array.from({ length: 7 }, (_, i) => {
                const day = new Date(w.getFullYear(), w.getMonth(), w.getDate() + i);
                const inMonth = day.getMonth() === month - 1;
                const list = inMonth ? byDay.get(day.getDate()) ?? [] : [];
                const weekend = i >= 5;
                const isToday = sameDay(day, today);
                const past = day < today;
                const starred = list.some((b) => star.isStarred(b.id));
                const shown = list.length > 4 ? list.slice(0, 3) : list;
                const fill = !inMonth ? '#06203D'
                  : list.length ? '#1C3A66'
                  : weekend ? '#12304F' : '#0D2846';
                const numColor = !inMonth ? '#33506E'
                  : isToday ? '#18FFFF'
                  : past ? 'rgba(255,255,255,0.38)'
                  : weekend ? '#FFFFFF' : '#C9D6E3';
                return (
                  <span
                    key={i}
                    className="mx-[1.5px] h-[50px] sm:h-16 rounded-[7px] px-[3px] pt-[3px] pb-0.5 flex flex-col gap-[3px]"
                    style={{ background: fill, outline: isToday ? '1px solid #18FFFF' : undefined, outlineOffset: -1 }}
                  >
                    <span className="flex items-center justify-between">
                      <span className="text-[11px] font-bold leading-none" style={{ color: numColor }}>
                        {day.getDate()}
                      </span>
                      {starred && <span className="text-[10px] leading-none text-amber-400">★</span>}
                    </span>
                    {list.length > 0 && (
                      <span className={`flex flex-wrap gap-0.5 ${past ? 'opacity-50' : ''}`}>
                        {shown.map((b) => <DayChip key={b.id} label={String(b.distance)} color={badgeColor(b)} />)}
                        {list.length > 4 && <DayChip label={`+${list.length - 3}`} color="#E3ECF5" />}
                      </span>
                    )}
                  </span>
                );
              })}
            </button>
          );
        })}
        {footer}
      </div>

      {/* Picked week */}
      <div className="-mx-2 mt-2 lg:mt-0">
        <WeekHeader
          first={weekBrevets.length ? new Date(weekBrevets[0].date) : sel}
          last={weekBrevets.length
            ? new Date(weekBrevets[weekBrevets.length - 1].date)
            : new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 6)}
          count={weekBrevets.length}
          past={weekBrevets.length > 0 && weekBrevets.every((b) => isCompleted(b))}
          locale={locale}
          sticky
        />
        {weekBrevets.length === 0 ? (
          <p className="text-center text-white/40 text-[13px] pt-5 pb-6">{t('calNoneWeek')}</p>
        ) : (
          <RowPanel items={weekBrevets} locale={locale} star={star} />
        )}
      </div>
    </div>
  );
}
