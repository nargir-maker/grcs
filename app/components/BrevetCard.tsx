// ── BrevetCard.tsx ─────────────────────────────────────────────────────────────
// Drop-in replacement card component for the brevets grid
// Usage: <BrevetCard b={brevet} hasCoOrg={hasCoOrg(brevet)} />

import { useEffect, useRef, useState } from 'react';
import { isNightStart } from '@/app/lib/nightStart';
import RouteTraceBanner from './RouteTraceBanner';
import { brevetTypeLabel, isHarCert } from '@/app/lib/brevetType';

interface BrevetCardProps {
  b: {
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
    allowPreRide?: boolean;
    allowPostRide?: boolean;
    entryCost?: number;
    hasMedal?: boolean;
    medalCost?: number;
  };
  hasCoOrg: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
}

const DIFF_EMOJI: Record<string, string> = {
  'ΕΥΚΟΛΟ':       '🟢',
  'ΜΕΤΡΙΟ':       '🟡',
  'ΔΥΣΚΟΛΟ':      '🟠',
  'ΠΟΛΥ ΔΥΣΚΟΛΟ': '🔴',
  'ΑΚΡΑΙΟ':       '💀',
  'ΘΡΥΛΙΚΟ':      '☠️',
};

// Same control-time bands as the brevet detail page's getTimeLimitHours —
// used here only to detect whether a brevet is currently in progress.
function getTimeLimitHours(distance: number): number {
  if (distance >= 1000) return 75;
  if (distance >= 600)  return 40;
  if (distance >= 400)  return 27;
  if (distance === 360) return 24;
  if (distance >= 300)  return 20;
  return 13.5;
}

export default function BrevetCard({ b, hasCoOrg, isFavorite, onToggleFavorite }: BrevetCardProps) {
  const hasImage = b.imageUrl && b.imageUrl.length > 0;
  const emoji    = DIFF_EMOJI[b.difficultyLabel] ?? '⚪';

  const dateObj = b.date ? new Date(b.date) : null;
  const dateStr = dateObj
    ? dateObj.toLocaleDateString('el-GR', {
        day: 'numeric', month: 'long', year: 'numeric',
      })
    : '—';
  const timeStr = dateObj && !isNaN(dateObj.getTime())
    ? dateObj.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' })
    : null;
  const isNight = !!dateObj && !isNaN(dateObj.getTime()) && isNightStart(dateObj);

  const startMs = dateObj && !isNaN(dateObj.getTime()) ? dateObj.getTime() : null;
  const isLive  = startMs !== null
    && Date.now() >= startMs
    && Date.now() <= startMs + getTimeLimitHours(b.distance) * 3600000;

  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => setHeaderHeight(entry.contentRect.height));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <a
      href={`/brevets/${b.id}`}
      className="group block no-underline transition-transform duration-200
        hover:scale-[1.06] hover:z-20 focus-visible:scale-[1.06] focus-visible:z-20"
      style={{ position: 'relative' }}
    >


      {/* ── Static border (always visible) ────────────────────────────────── */}
      <div
        className="absolute inset-0 rounded-2xl z-0"
        style={{
          padding: 1.5,
          background: `linear-gradient(135deg, 
            ${b.difficultyColor}60 0%, 
            rgba(6,182,212,0.3) 50%, 
            ${b.difficultyColor}40 100%)`,
          borderRadius: 16,
        }}
      />

      {/* ── Card body ─────────────────────────────────────────────────────── */}
      <div
        className="relative z-10 rounded-2xl overflow-hidden flex flex-col min-h-[300px]
          transition-[filter] duration-300 group-hover:brightness-110 group-hover:saturate-150"
        style={{
          margin: 1.5,
          backgroundImage: hasImage ? `url(${b.imageUrl})` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundColor: hasImage ? undefined : 'rgba(255,255,255,0.04)',
        }}
      >
        {/* "Live now" badge — brevet currently within its control-time window */}
        {isLive && (
          <div
            className="absolute top-3 right-3 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold text-white tracking-wide"
            style={{
              background: 'rgba(220,38,38,0.88)',
              boxShadow: '0 0 12px rgba(220,38,38,0.65)',
              backdropFilter: 'blur(4px)',
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            ΣΕ ΕΞΕΛΙΞΗ
          </div>
        )}

        {/* No-photo fallback: GPX route trace as a decorative background,
            clipped so it starts below the blurred header instead of hiding behind it */}
        {!hasImage && b.gpxUrl && <RouteTraceBanner gpxUrl={b.gpxUrl} topOffset={headerHeight} />}

        {/* Dark gradient overlay on photo — lightens on hover so the photo "lights up" */}
        {(hasImage || b.gpxUrl) && (
          <div className="absolute inset-0 transition-opacity duration-300 group-hover:opacity-70"
            style={{
              background: 'linear-gradient(to bottom, rgba(5,10,25,0.45) 0%, rgba(5,10,25,0.75) 55%, rgba(5,10,25,0.97) 100%)',
            }}
          />
        )}

        {/* ── GLASSMORPHISM HEADER ──────────────────────────────────────── */}
        <div
          ref={headerRef}
          className="relative z-10 flex items-center justify-between px-4 py-3"
          style={{
            background: 'linear-gradient(135deg, rgba(10,22,40,0.72) 0%, rgba(6,182,212,0.08) 100%)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            borderBottom: `1px solid rgba(255,255,255,0.09)`,
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 4px 24px rgba(0,0,0,0.3)',
          }}
        >
          {/* Left: logo + organizer name */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <img loading="lazy"
                src={hasCoOrg ? '/logos/both.png' : b.organizerLogo}
                alt={b.organizer}
                className="w-14 h-14 object-contain rounded-full"
                style={{
                  background: 'rgba(255,255,255,0.07)',
                  boxShadow: `0 0 0 1.5px rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.4)`,
                }}
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/logos/000000.png';
                }}
              />
              {/* Subtle glow ring behind logo */}
              <div
                className="absolute inset-0 rounded-full -z-10"
                style={{
                  boxShadow: `0 0 12px 2px ${b.difficultyColor}40`,
                }}
              />
            </div>
            <div className="min-w-0">
              <p className="text-white font-bold text-xs leading-tight truncate"
                style={{ textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}>
                {hasCoOrg ? 'Συνδιοργάνωση' : b.organizer}
              </p>
              <p className="text-white/40 text-[10px] leading-tight truncate">
                {b.certification} {brevetTypeLabel(b.type, isHarCert(b.certification))}
              </p>
              {(b.allowPreRide || b.allowPostRide || (b.entryCost ?? 0) > 0 || b.hasMedal) && (
                <div className="flex items-center gap-1 mt-1 flex-wrap">
                  {b.allowPreRide && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                      style={{ color: '#818cf8', background: 'rgba(129,140,248,0.15)', border: '1px solid rgba(129,140,248,0.3)' }}>
                      🌙 PRE
                    </span>
                  )}
                  {b.allowPostRide && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                      style={{ color: '#fb923c', background: 'rgba(251,146,60,0.15)', border: '1px solid rgba(251,146,60,0.3)' }}>
                      🌆 POST
                    </span>
                  )}
                  {(b.entryCost ?? 0) > 0 && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                      style={{ color: '#34d399', background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.3)' }}>
                      💶 {b.entryCost}€
                    </span>
                  )}
                  {b.hasMedal && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                      style={{ color: '#fbbf24', background: 'rgba(251,191,36,0.15)', border: '1px solid rgba(251,191,36,0.3)' }}>
                      🏅{(b.medalCost ?? 0) > 0 ? ` +${b.medalCost}€` : ''}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: favorite + distance + difficulty */}
          <div className="flex items-start gap-2 shrink-0 ml-3">
            {onToggleFavorite && (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleFavorite(b.id);
                }}
                title={isFavorite ? 'Αφαίρεση από αγαπημένα' : 'Προσθήκη στα αγαπημένα'}
                className="w-6 h-6 rounded-full flex items-center justify-center text-sm
                  transition-transform hover:scale-125 shrink-0"
              >
                {isFavorite ? '⭐' : '☆'}
              </button>
            )}
            <div className="flex flex-col items-end shrink-0">
            <span
              className="font-black text-2xl leading-none"
              style={{
                color: '#06b6d4',
                textShadow: '0 0 20px rgba(6,182,212,0.9), 0 0 40px rgba(6,182,212,0.5), 0 2px 4px rgba(0,0,0,0.9)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {b.distance}
              <span className="text-xs font-bold text-cyan-400/60 ml-0.5">km</span>
            </span>
            <span
              className="text-[10px] font-bold mt-0.5 tracking-wide"
              style={{
                color: b.difficultyColor,
                textShadow: `0 0 12px ${b.difficultyColor}99, 0 1px 3px rgba(0,0,0,0.9)`,
              }}
            >
              {emoji} {b.difficultyLabel}
            </span>
            </div>
          </div>
        </div>

        {/* ── CARD BODY ─────────────────────────────────────────────────── */}
        <div className="relative z-10 flex-1 flex flex-col justify-end p-5">

          {/* Title */}
          <h3
            className="text-white font-black text-lg leading-tight mb-1.5"
            style={{
              textShadow: '0 2px 12px rgba(0,0,0,0.9)',
              letterSpacing: '-0.02em',
            }}
          >
            {b.title}
          </h3>

          {/* Location */}
          <p className="text-white/55 text-xs mb-4 flex items-center gap-1.5">
            <span style={{ color: '#06b6d4' }}>📍</span>
            {b.start}
          </p>

          {/* ── Bottom info row ─────────────────────────────────────────── */}
          <div
            className="flex items-center justify-between flex-wrap gap-2 pt-3"
            style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}
          >
            <span className="text-white/45 text-xs flex items-center gap-1.5">
              📅 {dateStr}
              {timeStr && <>🕐 {timeStr}</>}
              {isNight && (
                <img loading="lazy"
                  src="/logos/moon.png"
                  alt="Νυχτερινή εκκίνηση"
                  title="Νυχτερινή εκκίνηση"
                  className="w-4 h-4 object-contain"
                />
              )}
            </span>

            <div className="flex items-center gap-3">
              {b.ascent > 0 && (
                <span className="flex items-center gap-1 text-white/40 text-xs">
                  <span>⛰️</span>
                  <span>{b.ascent.toLocaleString()}m+</span>
                </span>
              )}
{b.gpxUrl && (
  <button
    onClick={async (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        const res = await fetch(b.gpxUrl);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${b.title.replace(/\s+/g, '_')}.gpx`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        window.open(b.gpxUrl, '_blank');
      }
    }}
    className="text-xs font-bold px-2.5 py-1 rounded-lg transition-all
      hover:bg-cyan-500/20"
    style={{
      color: '#06b6d4',
      border: '1px solid rgba(6,182,212,0.3)',
      background: 'rgba(6,182,212,0.08)',
    }}
  >
    GPX ↓
  </button>
)}
            </div>
          </div>
        </div>

        {/* ── Hover shimmer effect ───────────────────────────────────────── */}
        <div
          className="absolute inset-0 opacity-0 group-hover:opacity-100
            transition-opacity duration-700 pointer-events-none"
          style={{
            background: `linear-gradient(105deg, 
              transparent 30%, 
              rgba(255,255,255,0.04) 50%, 
              transparent 70%)`,
          }}
        />
      </div>


    </a>
  );
}