'use client';
// Resupply stops along the route (water, cafés, pharmacies, …) — the web
// version of the app's «Στάσεις» list. Loads on first open: the app's shared
// copy if a rider already downloaded this route, else (on request) a download
// from Overpass in the browser. Rider information only, never control points.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  RESUPPLY_CATEGORIES, downloadResupply, kindLabel,
  type ResupplyCategory, type ResupplyData, type ResupplyStop,
} from '@/app/lib/resupply';

export interface ResupplyPin { lat: number; lng: number; color: string; label: string }

const CAT = Object.fromEntries(RESUPPLY_CATEGORIES.map((c) => [c.id, c])) as Record<ResupplyCategory, (typeof RESUPPLY_CATEGORIES)[number]>;
const DEFAULT_ON = RESUPPLY_CATEGORIES.filter((c) => c.defaultOn).map((c) => c.id);

type State =
  | { s: 'idle' } | { s: 'loading' } | { s: 'missing' } | { s: 'error' }
  | { s: 'downloading'; done: number; total: number }
  | { s: 'ready'; data: ResupplyData };

export default function ResupplySection({ brevetId, gpxUrl, onPins }: {
  brevetId: string;
  gpxUrl: string; // normalised URL (fetchable)
  onPins?: (pins: ResupplyPin[]) => void;
}) {
  const t = useTranslations('brevetDetail');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ s: 'idle' });
  const [cats, setCats] = useState<ResupplyCategory[]>(DEFAULT_ON);
  const abortRef = useRef<AbortController | null>(null);

  // First open → the shared copy (server route; CDN-cached for a day).
  function onToggle(isOpen: boolean) {
    setOpen(isOpen);
    if (!isOpen || state.s !== 'idle') return;
    setState({ s: 'loading' });
    fetch(`/api/brevet-resupply?id=${encodeURIComponent(brevetId)}`)
      .then(async (res) => {
        if (res.ok) setState({ s: 'ready', data: await res.json() });
        else setState({ s: 'missing' }); // 404, or the server can't read Firestore
      })
      .catch(() => setState({ s: 'missing' }));
  }

  useEffect(() => () => abortRef.current?.abort(), []);

  async function download() {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setState({ s: 'downloading', done: 0, total: 1 });
    try {
      const data = await downloadResupply(gpxUrl, (done, total) => {
        if (!ac.signal.aborted) setState({ s: 'downloading', done, total });
      }, ac.signal);
      if (!ac.signal.aborted) setState({ s: 'ready', data });
    } catch {
      if (!ac.signal.aborted) setState({ s: 'error' });
    }
  }

  const data = state.s === 'ready' ? state.data : null;
  const counts = useMemo(() => {
    const c: Partial<Record<ResupplyCategory, number>> = {};
    for (const s of data?.stops ?? []) c[s.cat] = (c[s.cat] ?? 0) + 1;
    return c;
  }, [data]);
  const visible = useMemo(() => (data?.stops ?? []).filter((s) => cats.includes(s.cat)), [data, cats]);

  // Pins for the route map: only while the section is open.
  useEffect(() => {
    if (!onPins) return;
    onPins(open ? visible.map((s) => ({
      lat: s.lat, lng: s.lng, color: CAT[s.cat].color,
      label: `${CAT[s.cat].icon} ${s.name ?? kindLabel(s.kind, locale)} · km ${s.km.toFixed(1)}`,
    })) : []);
  }, [open, visible, onPins, locale]);

  const toggleCat = (c: ResupplyCategory) =>
    setCats((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
      <details onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="flex items-center justify-between cursor-pointer list-none gap-3">
          <h2 className="text-white font-bold text-lg">{t('resupplyHeading')}</h2>
          <span className="text-cyan-400 text-xs border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 rounded-xl font-bold select-none flex-shrink-0">
            {t('toggleShow')}
          </span>
        </summary>

        <div className="mt-4">
          <p className="text-white/40 text-xs mb-4">{t('resupplyIntro')}</p>

          {state.s === 'loading' && <Spinner label={t('resupplyLoading')} />}

          {(state.s === 'missing' || state.s === 'error') && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-white/70 text-sm mb-3">
                {state.s === 'missing' ? t('resupplyMissing') : t('resupplyError')}
              </p>
              <button
                type="button"
                onClick={download}
                className="bg-cyan-500 hover:bg-cyan-400 text-black text-sm font-bold px-4 py-2 rounded-lg transition-colors"
              >
                {state.s === 'missing' ? t('resupplyDownload') : t('resupplyRetry')}
              </button>
            </div>
          )}

          {state.s === 'downloading' && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-white/70 text-sm mb-2">{t('resupplyDownloading', { done: state.done, total: state.total })}</p>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-cyan-500 transition-all" style={{ width: `${(state.done / Math.max(1, state.total)) * 100}%` }} />
              </div>
            </div>
          )}

          {data && (
            <>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {RESUPPLY_CATEGORIES.map((c) => {
                  const on = cats.includes(c.id);
                  const n = counts[c.id] ?? 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleCat(c.id)}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        on ? 'text-white border-transparent' : 'bg-white/5 text-white/50 hover:text-white border-white/10'}`}
                      style={on ? { backgroundColor: c.color } : undefined}
                    >
                      <span aria-hidden>{c.icon}</span>
                      {t(`resupplyCat_${c.id}`)}
                      <span className={on ? 'text-white/75' : 'text-white/30'}>{n}</span>
                    </button>
                  );
                })}
              </div>

              <p className="text-white/40 text-xs mb-2">
                {t('resupplyCount', { count: visible.length })}
                {' · '}
                {data.source === 'shared' ? t('resupplySourceShared') : t('resupplySourceLive')}
                {' · '}
                {new Date(data.fetchedAt).toLocaleDateString(locale === 'el' ? 'el-GR' : 'en-GB')}
                {!data.complete && <span className="text-amber-400"> · {t('resupplyPartial')}</span>}
              </p>

              {visible.length === 0 ? (
                <p className="text-white/30 text-sm py-6 text-center">{t('resupplyNone')}</p>
              ) : (
                <ul className="max-h-[480px] overflow-y-auto divide-y divide-white/5 rounded-xl border border-white/10">
                  {visible.map((s) => <StopRow key={`${s.id}@${s.km}`} s={s} locale={locale} t={t} />)}
                </ul>
              )}
              <p className="text-white/20 text-[11px] mt-2 text-right">© OpenStreetMap contributors</p>
            </>
          )}
        </div>
      </details>
    </div>
  );
}

function StopRow({ s, locale, t }: { s: ResupplyStop; locale: string; t: ReturnType<typeof useTranslations> }) {
  const c = CAT[s.cat];
  const kind = kindLabel(s.kind, locale);
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <span className="text-cyan-300 text-xs font-bold tabular-nums w-14 flex-shrink-0 pt-0.5">
        {s.km.toFixed(1)} km
      </span>
      <span
        className="w-6 h-6 rounded-full flex items-center justify-center text-[12px] flex-shrink-0"
        style={{ backgroundColor: c.color }}
        aria-hidden
      >
        {c.icon}
      </span>
      <div className="min-w-0 flex-1">
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-white text-sm font-medium hover:text-cyan-400 transition-colors"
        >
          {s.name ?? kind}
        </a>
        <div className="text-white/40 text-xs">
          {s.name ? `${kind} · ` : ''}
          {s.off < 50 ? t('resupplyOnRoute') : t('resupplyOff', { m: Math.round(s.off / 10) * 10 })}
          {s.hours && s.cat !== 'water' && <> · 🕐 {s.hours}</>}
        </div>
        {(s.phone || s.website) && (
          <div className="text-xs mt-0.5 flex flex-wrap gap-x-3">
            {s.phone && <a href={`tel:${s.phone.split(';')[0].replace(/\s/g, '')}`} className="text-cyan-400/80 hover:text-cyan-300">📞 {s.phone.split(';')[0]}</a>}
            {s.website && /^https?:\/\//.test(s.website) && (
              <a href={s.website} target="_blank" rel="noopener noreferrer" className="text-cyan-400/80 hover:text-cyan-300">🌐 {t('resupplyWebsite')}</a>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 py-6 justify-center">
      <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      <span className="text-white/50 text-sm">{label}</span>
    </div>
  );
}
