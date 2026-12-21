'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { db } from '@/app/lib/firebase';
import { useParams } from 'next/navigation';
import { doc, getDoc, getDocFromCache, getDocs, collection, query, where } from 'firebase/firestore';
import dynamic from 'next/dynamic';
import { useSession, signIn } from 'next-auth/react';
import { useTranslations, useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import RegistrationForm from '@/app/components/RegistrationForm';
import { decodeParam } from '@/app/lib/routeParams';
import { isNightStart } from '@/app/lib/nightStart';
import { useInterestedBrevets } from '@/app/lib/useInterestedBrevets';
import { useGpxUpdatedDate, normalizeGpxUrl } from '@/app/lib/gpxDates';
import RouteTraceBanner from '@/app/components/RouteTraceBanner';
import type { ResupplyPin } from '@/app/components/ResupplySection';
import { brevetTypeLabel, isHarCert } from '@/app/lib/brevetType';

const ResupplySection = dynamic(() => import('@/app/components/ResupplySection'), { ssr: false });


// Turns bare URLs (http(s):// or www.) inside plain text into clickable links.
function linkifyText(text: string) {
  const urlPattern = /(https?:\/\/[^\s]+|www\.[^\s]+)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  let match: RegExpExecArray | null;

  while ((match = urlPattern.exec(text)) !== null) {
    let url = match[0];
    const start = match.index;

    let trailing = '';
    while (url.length > 0 && /[.,;:!?)\]'"]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (!url) continue;

    if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
    const href = url.startsWith('www.') ? `https://${url}` : url;
    nodes.push(
      <a key={key++} href={href} target="_blank" rel="noopener noreferrer"
        className="text-cyan-400 hover:text-cyan-300 underline break-all transition-colors">
        {url}
      </a>
    );
    if (trailing) nodes.push(trailing);

    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function WeatherLoading() {
  const t = useTranslations('brevetDetail');
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
      <div className="flex items-center gap-3 text-white/40 text-sm">
        <div className="w-4 h-4 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
        {t('loadingWeather')}
      </div>
    </div>
  );
}

const WeatherStrip = dynamic(() => import('@/app/components/WeatherStrip'), {
  ssr: false,
  loading: () => <WeatherLoading />,
});

function ChartLoading() {
  const t = useTranslations('brevetDetail');
  return (
    <div className="h-48 bg-white/5 rounded-xl border border-white/10 flex items-center justify-center">
      <p className="text-white/30 text-sm">{t('loadingChart')}</p>
    </div>
  );
}

const ElevationChart = dynamic(() => import('@/app/components/ElevationChart'), {
  ssr: false,
  loading: () => <ChartLoading />,
});

function MapLoading() {
  const t = useTranslations('brevetDetail');
  return (
    <div className="h-96 bg-white/5 rounded-xl border border-white/10 flex items-center justify-center">
      <p className="text-white/30 text-sm">{t('loadingMap')}</p>
    </div>
  );
}

const BrevetMap = dynamic(() => import('@/app/components/BrevetMap'), {
  ssr: false,
  loading: () => <MapLoading />,
});

// ── Types ──────────────────────────────────────────────────────────────────────
interface ClimbSegment {
  startKm: number; endKm: number; category: string;
  avgGrade: number; maxGrade: number; elevationGain: number;
}
interface ControlPoint {
  km: number; name: string; lat: number; lng: number; isManned: boolean;
}
interface BrevetDetail {
  id: string; title: string; distance: number; date: string;
  organizer: string; organizerId: string; coOrganizerId: string;
  start: string; finish: string; ascent: number; certification: string;
  type: string; gpxUrl: string; mapUrl: string; description: string;
  imageUrl: string; startCoords: string; finishCoords: string;
  controls: ControlPoint[]; difficultyLabel: string; difficultyColor: string;
  difficultyEmoji: string; wcs: number; climbCount: number; duration: string;
  organizerLogo: string; climbProfile: ClimbSegment[];
  externalRegistration: string;
  allowPreRide: boolean; allowPostRide: boolean;
  entryCost: number; hasMedal: boolean; medalCost: number;
  videoUrl: string;
}

// Extracts an 11-char YouTube video id from any common URL shape
// (youtu.be/, watch?v=, /shorts/, /embed/, /live/) or a bare id — same
// matching the Flutter app's `Brevet.youtubeId` getter uses.
function extractYoutubeId(url: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/(?:youtu\.be\/|\/(?:shorts|embed|live)\/|[?&]v=)([\w-]{11})/);
  return m ? m[1] : null;
}

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

// iloveGPX route flythroughs fly by too fast — half speed matches the
// Flutter app's BrevetHeroVideo (`_kRate`).
const YOUTUBE_PLAYBACK_RATE = 0.5;

let ytApiPromise: Promise<void> | null = null;
function loadYoutubeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise<void>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    // Blocked (ad blocker, school/work network) or offline: let the hero
    // fall back, and let a later page try again.
    script.onerror = () => { ytApiPromise = null; script.remove(); reject(new Error('YouTube API failed to load')); };
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

// Contain-fits the video at its native 16:9 ratio inside whatever box the hero
// gives it — never cropping — so YouTube's own player never has to draw its
// own black letterbox bars. Any leftover space is just this wrapper's own
// (page-blue) background showing through, not baked-in video pixels.
// Loaded via the YouTube IFrame Player API (not a static embed `src`) so
// playback rate can be forced to half speed, same as the Flutter app.
// If the video can't play (removed, private, embedding disabled, or the
// YouTube script is blocked) the hero shows `fallback` instead of a blank box.
function YoutubeHero({ youtubeId, title, fallback }: {
  youtubeId: string; title: string; fallback?: React.ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const fitsByHeight = width / height > 16 / 9;
      setSize(fitsByHeight ? { w: height * 16 / 9, h: height } : { w: width, h: width * 9 / 16 });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!size || !mountRef.current || failed) return;
    let destroyed = false;
    // No answer from YouTube at all (script hangs): give up after a while.
    const timeout = setTimeout(() => { if (!destroyed && !playerRef.current) setFailed(true); }, 12000);
    loadYoutubeApi().then(() => {
      if (destroyed || !mountRef.current) return;
      playerRef.current = new window.YT.Player(mountRef.current, {
        videoId: youtubeId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1, mute: 1, loop: 1, playlist: youtubeId,
          controls: 0, playsinline: 1, modestbranding: 1, rel: 0,
        },
        events: {
          onReady: (e: any) => {
            e.target.mute();
            e.target.setPlaybackRate(YOUTUBE_PLAYBACK_RATE);
            e.target.playVideo();
            try { e.target.getIframe().title = title; } catch {}
          },
          onStateChange: (e: any) => {
            if (
              e.data === window.YT.PlayerState.PLAYING &&
              e.target.getPlaybackRate() !== YOUTUBE_PLAYBACK_RATE
            ) {
              e.target.setPlaybackRate(YOUTUBE_PLAYBACK_RATE);
            }
          },
          // 2 bad id · 5 HTML5 error · 100 removed/private · 101/150 no embedding
          onError: () => { if (!destroyed) setFailed(true); },
        },
      });
    }).catch(() => { if (!destroyed) setFailed(true); });
    return () => {
      destroyed = true;
      clearTimeout(timeout);
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
  }, [youtubeId, size !== null, failed]);

  if (failed) return <>{fallback ?? null}</>;

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0 flex items-center justify-center"
      style={{ background: '#0A1628' }}
    >
      {size && <div ref={mountRef} style={{ width: size.w, height: size.h, pointerEvents: 'none' }} />}
    </div>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function getDifficultyInfo(bdi: number) {
  if (bdi < 4)  return { label: 'diffEasy',      color: '#2E7D32', emoji: '🟢' };
  if (bdi < 7)  return { label: 'diffMedium',     color: '#F9A825', emoji: '🟡' };
  if (bdi < 10) return { label: 'diffHard',       color: '#E65100', emoji: '🟠' };
  if (bdi < 14) return { label: 'diffVeryHard',   color: '#D32F2F', emoji: '🔴' };
  if (bdi < 19) return { label: 'diffExtreme',    color: '#6A1B9A', emoji: '💀' };
  return         { label: 'diffLegendary',        color: '#1A1A1A', emoji: '☠️' };
}

function computeBDI(wcs: number, km: number, ascent: number) {
  if (km <= 0) return 0;
  if (wcs > 0) return Math.log(km / 100 + 1) * 2.2 + wcs / 1403;
  return (km / 100) * (1 + ascent / (km * 8));
}
function getTimeLimit(distance: number, hoursLabel: string) {
  if (distance >= 1000) return `75:00 ${hoursLabel}`;
  if (distance >= 600)  return `40:00 ${hoursLabel}`;
  if (distance >= 400)  return `27:00 ${hoursLabel}`;
  if (distance === 360) return `24:00 ${hoursLabel}`;
  if (distance >= 300)  return `20:00 ${hoursLabel}`;
  return `13:30 ${hoursLabel}`;
}
function getTimeLimitHours(distance: number) {
  if (distance >= 1000) return 75;
  if (distance >= 600)  return 40;
  if (distance >= 400)  return 27;
  if (distance === 360) return 24;
  if (distance >= 300)  return 20;
  return 13.5;
}
function getOpenTime(cpKm: number, startDate: Date, locale: string) {
  const maxSpeed = cpKm <= 200 ? 34 : cpKm <= 400 ? 32 : 30;
  const t = new Date(startDate.getTime() + (cpKm / maxSpeed) * 3600000);
  return t.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}
function getCloseTime(cpKm: number, startDate: Date, locale: string) {
  const hours = cpKm === 0 ? 1 : cpKm <= 600 ? cpKm / 15 : cpKm / 11.428;
  const t = new Date(startDate.getTime() + hours * 3600000);
  return t.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}
function fmtHM(h: number, m: number) {
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
}
function fmtDuration(totalMinutes: number, hourAbbrev: string, minuteAbbrev: string) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m === 0 ? `${h}${hourAbbrev}` : `${h}${hourAbbrev} ${m}${minuteAbbrev}`;
}

// ── Jean Meeus sunrise/sunset — accurate to ~1 min ────────────────────────────
function getSunTimes(lat: number, lng: number, date: Date): { sunrise: Date; sunset: Date } {
  let mo = date.getMonth() + 1;
  let yr = date.getFullYear();
  if (mo <= 2) { yr -= 1; mo += 12; }
  const A = Math.floor(yr / 100);
  const B = 2 - A + Math.floor(A / 4);
  const JD = Math.floor(365.25 * (yr + 4716)) + Math.floor(30.6001 * (mo + 1)) + date.getDate() + B - 1524.5;
  const n = JD - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * Math.PI / 180;
  const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * Math.PI / 180;
  const eps = (23.439 - 0.0000004 * n) * Math.PI / 180;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const latR = lat * Math.PI / 180;
  const cosH = (Math.cos(90.833 * Math.PI / 180) - Math.sin(dec) * Math.sin(latR))
             / (Math.cos(dec) * Math.cos(latR));
  // Fallback for polar day/night
  if (cosH < -1 || cosH > 1) {
    const sr = new Date(date); sr.setHours(6, 0, 0, 0);
    const ss = new Date(date); ss.setHours(20, 0, 0, 0);
    return { sunrise: sr, sunset: ss };
  }
  const H = Math.acos(cosH) * 180 / Math.PI;
  const B2 = 2 * Math.PI / 365 * (n - 81);
  const eqT = 9.87 * Math.sin(2 * B2) - 7.53 * Math.cos(B2) - 1.5 * Math.sin(B2);
  const solarNoonUtc = 12 - lng / 15 - eqT / 60;
  // Use device timezone offset (includes DST)
  const tzH = -date.getTimezoneOffset() / 60;
  const srLocal = solarNoonUtc - H / 15 + tzH;
  const ssLocal = solarNoonUtc + H / 15 + tzH;
  function toDate(localH: number): Date {
    const d = new Date(date);
    const h = Math.floor(localH) % 24;
    const m = Math.round((localH % 1) * 60);
    d.setHours(h < 0 ? h + 24 : h, m, 0, 0);
    return d;
  }
  return { sunrise: toDate(srLocal), sunset: toDate(ssLocal) };
}

// ── Total darkness across the full brevet window ────────────────────────────
// Loops over every calendar day the brevet touches (not just the start day),
// so multi-day distances (400/600/1000km) correctly sum every night instead
// of only the first one. Reduces to the original single-night formula when
// the brevet fits inside one calendar day. Returns milliseconds.
function computeTotalDarkness(lat: number, lng: number, brevetStart: Date, brevetEnd: Date): number {
  const startDay = new Date(brevetStart.getFullYear(), brevetStart.getMonth(), brevetStart.getDate());
  const endDay   = new Date(brevetEnd.getFullYear(), brevetEnd.getMonth(), brevetEnd.getDate());
  const spanDays = Math.round((endDay.getTime() - startDay.getTime()) / 86400000) + 1;

  const dailySun = Array.from({ length: spanDays }, (_, i) => {
    const d = new Date(startDay);
    d.setDate(d.getDate() + i);
    return getSunTimes(lat, lng, d);
  });

  let darkness = 0;

  // Pre-dawn darkness on the first day.
  const firstLightsOff = new Date(dailySun[0].sunrise.getTime() - 30 * 60000);
  if (brevetStart < firstLightsOff) {
    const segEnd = brevetEnd < firstLightsOff ? brevetEnd : firstLightsOff;
    darkness += segEnd.getTime() - brevetStart.getTime();
  }

  // Full nights between consecutive days.
  for (let i = 0; i < spanDays - 1; i++) {
    const lightsOn  = new Date(dailySun[i].sunset.getTime() + 30 * 60000);
    const lightsOff = new Date(dailySun[i + 1].sunrise.getTime() - 30 * 60000);
    const segStart = lightsOn > brevetStart ? lightsOn : brevetStart;
    const segEnd   = lightsOff < brevetEnd ? lightsOff : brevetEnd;
    if (segEnd > segStart) darkness += segEnd.getTime() - segStart.getTime();
  }

  // Post-dusk darkness on the last day.
  const lastLightsOn = new Date(dailySun[spanDays - 1].sunset.getTime() + 30 * 60000);
  if (brevetEnd > lastLightsOn) {
    const segStart = brevetStart > lastLightsOn ? brevetStart : lastLightsOn;
    darkness += brevetEnd.getTime() - segStart.getTime();
  }

  return darkness;
}

// ── DaylightSection component ─────────────────────────────────────────────────
function DaylightSection({ startCoords, startDate, distanceKm }: {
  startCoords: string;
  startDate: Date;
  distanceKm: number;
}) {
  const t = useTranslations('brevetDetail');
  const [expanded, setExpanded] = useState(false);

  const parts = startCoords.split(',');
  const lat = parseFloat(parts[0]);
  const lng = parseFloat(parts[1]);
  if (isNaN(lat) || isNaN(lng)) return null;

  const { sunrise, sunset } = getSunTimes(lat, lng, startDate);

  // ACP rule
  const lightsOn  = new Date(sunset.getTime()  + 30 * 60000);
  const lightsOff = new Date(sunrise.getTime() - 30 * 60000);

  const timeLimitH  = getTimeLimitHours(distanceKm);
  const brevetEnd   = new Date(startDate.getTime() + timeLimitH * 3600000);
  const avgSpeed    = 15; // assumed for static view

  // km at lights-on
  const msToLightsOn  = lightsOn.getTime() - startDate.getTime();
  const hoursToLightsOn = msToLightsOn / 3600000;
  const kmAtLightsOn  = Math.round(hoursToLightsOn * avgSpeed);

  // Total darkness/daylight across the full (possibly multi-day) brevet
  // window — sums every night the brevet touches, not just the first one.
  const darkMinutes = Math.round(computeTotalDarkness(lat, lng, startDate, brevetEnd) / 60000);
  const totalWindowMin = Math.round((brevetEnd.getTime() - startDate.getTime()) / 60000);
  const totalDaylightMin = totalWindowMin - darkMinutes;
  const spanDays = Math.round(
    (new Date(brevetEnd.getFullYear(), brevetEnd.getMonth(), brevetEnd.getDate()).getTime() -
     new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()).getTime()) / 86400000
  ) + 1;

  // Daylight duration (start day only — used for the "Daylight" chip/bar)
  const daylightMin = Math.round((sunset.getTime() - sunrise.getTime()) / 60000);

  const hourAbbrev = t('hourAbbrev');
  const minuteAbbrev = t('minuteAbbrev');

  // Bar: full 24h scale
  function pct(dt: Date) {
    const dayStart = new Date(startDate);
    dayStart.setHours(0, 0, 0, 0);
    const minOfDay = (dt.getTime() - dayStart.getTime()) / 60000;
    return Math.min(100, Math.max(0, (minOfDay / 1440) * 100));
  }
  const sunrisePct  = pct(sunrise);
  const sunsetPct   = pct(sunset);
  const lightsOnPct = pct(lightsOn);
  const lightsOffPct = pct(lightsOff);
  const brevetStartPct = pct(startDate);
  const brevetEndPct   = pct(brevetEnd);

  function fmt(d: Date) {
    return fmtHM(d.getHours(), d.getMinutes());
  }

  const needsLights = kmAtLightsOn > 0 && kmAtLightsOn < distanceKm && hoursToLightsOn > 0;

  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
      {/* ── HEADER ── */}
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center justify-between text-left"
      >
        <h2 className="text-white font-bold text-lg flex items-center gap-2">
          {t('daylightHeading')}
        </h2>
        <span className="text-lime-400 text-xl">{expanded ? '▲' : '☞'}</span>
      </button>

      {expanded && (
        <div className="mt-5">

          {/* ── GRADIENT BAR ── */}
          <div className="relative mb-1">
            {/* Above bar: night + lights labels */}
            <div className="relative h-5 mb-1 text-xs">
              {/* 🌙 left night */}
              {lightsOffPct > 2 && (
                <span className="absolute text-slate-400 text-[10px]"
                  style={{ left: `${lightsOffPct / 2}%`, transform: 'translateX(-50%)' }}>
                  {t('night')}
                </span>
              )}
              {/* 💡 lights off */}
              {lightsOffPct > 2 && lightsOffPct < 98 && (
                <span className="absolute text-blue-300 font-bold text-[10px]"
                  style={{ left: `${lightsOffPct}%`, transform: 'translateX(-50%)' }}>
                  💡 {fmt(lightsOff)}
                </span>
              )}
              {/* 💡 lights on */}
              {lightsOnPct < 98 && (
                <span className="absolute text-amber-300 font-bold text-[10px]"
                  style={{ left: `${lightsOnPct}%`, transform: 'translateX(-50%)' }}>
                  💡 {fmt(lightsOn)}
                </span>
              )}
              {/* 🌙 right night */}
              {lightsOnPct < 98 && (
                <span className="absolute text-slate-400 text-[10px]"
                  style={{ left: `${lightsOnPct + (100 - lightsOnPct) / 2}%`, transform: 'translateX(-50%)' }}>
                  {t('night')}
                </span>
              )}
            </div>

            {/* The bar */}
            <div className="relative h-11 rounded-xl overflow-hidden"
              style={{
                background: `linear-gradient(to right,
                  #0A0F2E 0%,
                  #0A0F2E ${Math.max(0, sunrisePct - 4)}%,
                  #FF8C42 ${sunrisePct}%,
                  #87CEEB ${Math.min(100, sunrisePct + 4)}%,
                  #87CEEB ${Math.max(0, sunsetPct - 4)}%,
                  #FF8C42 ${sunsetPct}%,
                  #0A0F2E ${Math.min(100, sunsetPct + 4)}%,
                  #0A0F2E 100%)`
              }}>

              {/* Dark overlays with stars */}
              {lightsOffPct > 0 && (
                <div className="absolute top-0 left-0 h-full bg-[#0A0F2E]/50 flex items-center justify-center overflow-hidden"
                  style={{ width: `${lightsOffPct}%` }}>
                  <span className="text-white/20 text-xs tracking-widest">· · · · ·</span>
                </div>
              )}
              {lightsOnPct < 100 && (
                <div className="absolute top-0 h-full bg-[#0A0F2E]/50 flex items-center justify-center overflow-hidden"
                  style={{ left: `${lightsOnPct}%`, width: `${100 - lightsOnPct}%` }}>
                  <span className="text-white/20 text-xs tracking-widest">· · · · ·</span>
                </div>
              )}

              {/* Brevet window highlight */}
              <div className="absolute top-0 h-full border-x-2 border-white/60 bg-white/10"
                style={{
                  left: `${brevetStartPct}%`,
                  width: `${brevetEndPct - brevetStartPct}%`
                }}>
                {/* Start triangle */}
                <div className="absolute -top-0 left-0 w-0 h-0"
                  style={{ borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '7px solid rgba(255,255,255,0.9)' }} />
                {/* End triangle */}
                <div className="absolute -top-0 right-0 w-0 h-0"
                  style={{ borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '7px solid rgba(255,255,255,0.9)' }} />
              </div>

              {/* Lights ON line */}
              {lightsOnPct > 0 && lightsOnPct < 100 && (
                <div className="absolute top-0 h-full w-0.5 bg-amber-400/90"
                  style={{ left: `${lightsOnPct}%` }} />
              )}
              {/* Lights OFF line */}
              {lightsOffPct > 0 && lightsOffPct < 100 && (
                <div className="absolute top-0 h-full w-0.5 bg-blue-300/90"
                  style={{ left: `${lightsOffPct}%` }} />
              )}
            </div>

            {/* Below bar: sunrise + sunset */}
            <div className="relative h-5 mt-1 text-[10px]">
              <span className="absolute text-orange-400 font-bold"
                style={{ left: `${sunrisePct}%`, transform: 'translateX(-50%)' }}>
                🌅 {fmt(sunrise)}
              </span>
              <span className="absolute text-orange-600 font-bold"
                style={{ left: `${sunsetPct}%`, transform: 'translateX(-50%)' }}>
                🌇 {fmt(sunset)}
              </span>
            </div>

            {/* Hour markers */}
            <div className="flex justify-between text-[9px] text-white/30 mt-1">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>24:00</span>
            </div>
          </div>

          {/* ── TOTAL NIGHT / DAY (multi-day-aware) ── */}
          <div className="flex flex-wrap gap-2 mt-4">
            <span className="flex-1 min-w-[140px] rounded-xl px-4 py-3 flex items-center gap-2 border"
              style={{ background: '#05070F', borderColor: 'rgba(121,134,203,0.35)' }}>
              <span className="text-xl">🌙</span>
              <span className="flex flex-col leading-tight">
                <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: '#7986CB' }}>
                  {t('totalNight')}
                </span>
                <span className="text-sm font-bold text-white">{fmtDuration(darkMinutes, hourAbbrev, minuteAbbrev)}</span>
              </span>
            </span>
            <span className="flex-1 min-w-[140px] rounded-xl px-4 py-3 flex items-center gap-2 border"
              style={{ background: '#F4F9FC', borderColor: 'rgba(1,87,155,0.25)' }}>
              <span className="text-xl">☀️</span>
              <span className="flex flex-col leading-tight">
                <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: '#0288D1' }}>
                  {t('totalDay')}
                </span>
                <span className="text-sm font-bold" style={{ color: '#01579B' }}>{fmtDuration(totalDaylightMin, hourAbbrev, minuteAbbrev)}</span>
              </span>
            </span>
          </div>
          {spanDays > 1 && (
            <p className="text-white/30 text-[10px] mt-1.5">
              {t('multiDayNote', { days: spanDays })}
            </p>
          )}

          {/* ── CHIPS ── */}
          <div className="flex flex-wrap gap-2 mt-4">
            <span className="bg-orange-500/15 border border-orange-500/30 text-orange-400
              text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1">
              🌅 {t('sunrise')} <span className="text-orange-300">{fmt(sunrise)}</span>
            </span>
            <span className="bg-orange-700/15 border border-orange-700/30 text-orange-500
              text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1">
              🌇 {t('sunset')} <span className="text-orange-400">{fmt(sunset)}</span>
            </span>
            <span className="bg-amber-500/15 border border-amber-500/30 text-amber-400
              text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1">
              💡 {t('lightsOn')} <span className="text-amber-300">{fmt(lightsOn)}</span>
            </span>
            <span className="bg-blue-500/15 border border-blue-500/30 text-blue-300
              text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1">
              💡 {t('lightsOff')} <span className="text-blue-200">{fmt(lightsOff)}</span>
            </span>
            <span className="bg-yellow-500/15 border border-yellow-500/30 text-yellow-400
              text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1">
              ☀️ {t('daylightChip')} <span className="text-yellow-300">{fmtDuration(daylightMin, hourAbbrev, minuteAbbrev)}</span>
            </span>
          </div>

          {/* ── KM AT LIGHTS ON ── */}
          {needsLights && (
            <div className="mt-4 bg-amber-500/10 border border-amber-500/25
              rounded-xl px-4 py-3 flex items-start gap-3">
              <span className="text-2xl">🦺</span>
              <p className="text-amber-300 text-sm font-semibold">
                {t('needsLightsPre')}{' '}
                <span className="text-amber-200">km {kmAtLightsOn}</span>{' '}
                (~{fmt(lightsOn)})
              </p>
            </div>
          )}

          {/* ── DARKNESS DURATION ── */}
          {darkMinutes > 0 && (
            <div className="mt-3 bg-white/5 border border-white/10
              rounded-xl px-4 py-3 flex items-start gap-3">
              <span className="text-2xl">🔋</span>
              <p className="text-white/70 text-sm">
                {t('darknessPre')}{' '}
                <span className="text-amber-400 font-bold">{fmtDuration(darkMinutes, hourAbbrev, minuteAbbrev)}</span>{' '}
                {spanDays > 1 ? t('darknessTotal') : t('darknessContinuous')} {t('darknessPost')}
              </p>
            </div>
          )}

          {/* ── ACP FOOTNOTE ── */}
          <p className="text-white/25 text-[10px] italic mt-4">
            {t('acpFootnote')}
          </p>
        </div>
      )}
    </div>
  );
}


// ── BackButton ─────────────────────────────────────────────────────────────────
function BackButton() {
  const t = useTranslations('brevetDetail');
  const [href, setHref] = useState('/brevets');
  const [label, setLabel] = useState(t('backToBrevets'));
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const from = p.get('from'); const clubId = p.get('clubId');
    if (from === 'organizer' && clubId) {
      setHref(`/brevets?organizer=${clubId}`);
      setLabel(t('backToMyBrevets'));
    }
  }, [t]);
  return (
    <Link href={href} className="inline-flex items-center gap-2 text-white/40 hover:text-white text-sm mb-8 transition-colors">
      {label}
    </Link>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function BrevetDetailPage() {
  const t = useTranslations('brevetDetail');
  const locale = useLocale();
  const dateLocale = locale === 'el' ? 'el-GR' : 'en-US';
  const params = useParams();
  const id = decodeParam(params.id as string);
  const [brevet, setBrevet] = useState<BrevetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const { data: session } = useSession();
  const [isAdmin, setIsAdmin] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [scrubberKm, setScrubberKm] = useState<number | null>(null);
  const handleScrub = useCallback((km: number | null) => setScrubberKm(km), []);
  const [resupplyPins, setResupplyPins] = useState<ResupplyPin[]>([]);
  const { isInterested, toggle: toggleFavorite } = useInterestedBrevets();
  const { date: gpxUpdatedAt, isRecent: gpxUpdatedRecently } = useGpxUpdatedDate(brevet?.gpxUrl);

  useEffect(() => {
    const email = session?.user?.email;
    if (!email) return;
    (async () => {
      try {
        const usersSnap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
        if (usersSnap.empty) return;
        const linkedId = usersSnap.docs[0].data().linkedLegacyMemberId?.toString() ?? '';
        if (!linkedId) return;
        const memberSnap = await getDoc(doc(db, 'members', linkedId));
        if (memberSnap.exists() && memberSnap.data().account_type === 'admin') setIsAdmin(true);
      } catch { /* skip */ }
    })();
  }, [session]);

  useEffect(() => {
    async function fetchBrevet() {
      try {
        let docSnap;
        try {
          docSnap = await getDocFromCache(doc(db, 'all_brevets', id));
          console.log('Detail: loaded from cache');
        } catch {
          docSnap = await getDoc(doc(db, 'all_brevets', id));
          console.log('Detail: loaded from server');
        }
        if (!docSnap.exists()) { setLoading(false); return; }
        const d = docSnap.data();
        const info  = d.info  || {};
        const route = d.route || {};
        const extra = d.extra || {};
        const organizerId   = info.organizerId?.toString()   ?? '';
        const coOrganizerId = info.coOrganizerId?.toString() ?? '';
        let organizerName = ''; let organizerLogo = '/logos/000000.png';
        if (organizerId) {
          const clubDoc = await getDoc(doc(db, 'clubs', organizerId));
          if (clubDoc.exists()) {
            const cd = clubDoc.data();
            organizerName = cd.CLUB_NAME_SHORT_EN || cd.CLUB_NAME_SHORT_GR || organizerId;
            organizerLogo = `/logos/${organizerId}.png`;
          }
        }
        const rawControls = Array.isArray(d.controls) ? d.controls : [];
        const controls: ControlPoint[] = rawControls.map((c: any) => ({
          km: parseInt(c.km?.toString() ?? '0') || 0,
          name: c.name?.toString() ?? '',
          lat: parseFloat(c.lat?.toString() ?? '0') || 0,
          lng: parseFloat(c.lng?.toString() ?? '0') || 0,
          isManned: c.isManned === true,
        }));
        const km     = parseInt(info.distance?.toString() ?? '0') || 0;
        const ascent = parseInt(route.ascent?.toString()  ?? '0') || 0;
        const wcs    = parseFloat(route.wcs?.toString()   ?? '0') || 0;
        const bdi    = computeBDI(wcs, km, ascent);
        const { label, color, emoji } = getDifficultyInfo(bdi);
        let parsedDate = '';
        try {
          const dateStr = info.date?.toString() ?? '';
          const d2 = new Date(dateStr.split('+')[0]);
          if (!isNaN(d2.getTime())) parsedDate = d2.toISOString();
        } catch { parsedDate = ''; }
        const certNorm    = (info.certification?.toString() ?? '').toUpperCase().replace(/[.\s]/g, '');
        const harFallback = certNorm.includes('HAR');
        setBrevet({
          id: docSnap.id, title: info.title?.toString() ?? docSnap.id,
          distance: km, date: parsedDate, organizer: organizerName,
          organizerId, coOrganizerId,
          start: route.start?.toString() ?? '', finish: route.finish?.toString() ?? '',
          ascent, certification: info.certification?.toString() ?? '',
          type: info.type?.toString() ?? 'BRM',
          gpxUrl: normalizeGpxUrl(route.gpxUrl?.toString() ?? ''), mapUrl: route.mapUrl?.toString() ?? '',
          externalRegistration: extra.registration?.toString() ?? '',
          description: extra.description?.toString() ?? '',
          imageUrl: extra.imageUrl?.toString() ?? '',
          startCoords: route.startCoords?.toString() ?? '',
          finishCoords: route.finishCoords?.toString() ?? '',
          controls, difficultyLabel: label, difficultyColor: color, difficultyEmoji: emoji,
          wcs, climbCount: parseInt(route.climbCount?.toString() ?? '0') || 0,
          duration: getTimeLimit(km, t('hoursUnit')), organizerLogo,
          allowPreRide:  extra.allowPreRide  !== undefined ? !!extra.allowPreRide  : harFallback,
          allowPostRide: extra.allowPostRide !== undefined ? !!extra.allowPostRide : harFallback,
          entryCost: parseFloat(extra.entryCost?.toString() ?? '0') || 0,
          hasMedal: extra.hasMedal === true,
          medalCost: parseFloat(extra.medalCost?.toString() ?? '0') || 0,
          videoUrl: d.videoUrl?.toString() ?? '',
          climbProfile: (() => {
            const raw = route.climbProfile;
            if (!raw) return [];
            const entries = Array.isArray(raw) ? raw : Object.values(raw);
            return entries.map((c: any) => {
              const avgGrad = parseFloat(c.avgGrad?.toString() ?? '0') || 0;
              const distKm  = parseFloat(c.distKm?.toString()  ?? '0') || 0;
              const gainM   = parseFloat(c.gainM?.toString()   ?? '0') || 0;
              const score   = distKm > 0 ? (gainM * gainM) / (distKm * 1000) : 0;
              const category = (score >= 64 || gainM >= 800) ? 'HC'
                : score >= 32 ? 'C1' : score >= 16 ? 'C2' : score >= 8 ? 'C3' : 'C4';
              return {
                startKm: parseFloat(c.startKm?.toString() ?? '0') || 0,
                endKm: parseFloat(c.endKm?.toString() ?? '0') || 0,
                category, avgGrade: avgGrad,
                maxGrade: parseFloat(c.maxGrad?.toString() ?? '0') || 0,
                elevationGain: gainM,
              };
            });
          })(),
        });
      } catch (e) { console.error('Error fetching brevet:', e); }
      finally { setLoading(false); }
    }
    if (id) fetchBrevet();
  }, [id, t]);

  if (loading) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-white/50 text-sm">{t('loadingBrevet')}</p>
      </div>
    </div>
  );

  if (!brevet) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <p className="text-white/30 text-lg">{t('notFound')}</p>
    </div>
  );

  const startDate = brevet.date ? new Date(brevet.date) : null;
  const isCoOrg   = brevet.coOrganizerId && brevet.coOrganizerId !== '' && brevet.coOrganizerId !== '0';
  const youtubeId = extractYoutubeId(brevet.videoUrl);

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">

        <div className="flex items-center justify-between mb-2">
          <BackButton />
          <div className="flex items-center gap-2">
            <button
              onClick={() => toggleFavorite(id)}
              title={isInterested(id) ? t('removeFavorite') : t('addFavorite')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold
                border border-white/15 bg-white/5 text-white/70
                hover:bg-white/10 transition-all"
            >
              {isInterested(id) ? t('favoriteOn') : t('favoriteOff')}
            </button>
            {isAdmin && (
              <Link href={`/organizer/brevet/${id}/edit`}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold
                  border border-amber-400/40 bg-amber-500/10 text-amber-300
                  hover:bg-amber-500/20 transition-all">
                {t('adminEdit')}
              </Link>
            )}
          </div>
        </div>

        {/* ── HERO ── */}
        <div className="relative mb-40">
          <div className="relative h-72 rounded-2xl overflow-hidden border border-white/10 bg-white/5">
            {youtubeId ? (
              <YoutubeHero youtubeId={youtubeId} title={brevet.title} fallback={
                brevet.imageUrl
                  ? <img src={brevet.imageUrl} alt={brevet.title} className="w-full h-full object-cover" />
                  : brevet.gpxUrl ? <RouteTraceBanner gpxUrl={brevet.gpxUrl} /> : null
              } />
            ) : brevet.imageUrl ? (
              <img src={brevet.imageUrl} alt={brevet.title} className="w-full h-full object-cover" />
            ) : (
              brevet.gpxUrl && <RouteTraceBanner gpxUrl={brevet.gpxUrl} />
            )}
          </div>
          {startDate && isNightStart(startDate) && (
            <div className="absolute top-3 right-3 z-20 flex flex-col items-center gap-1.5">
              <div className="w-16 h-16 rounded-full bg-black/40 backdrop-blur-sm border border-white/20 shadow-lg flex items-center justify-center">
                <img src="/logos/moon.png" alt={t('nightStartAlt')} className="w-11 h-11 object-contain" />
              </div>
              <span className="bg-white/90 text-[#1A237E] text-[10px] font-bold px-2 py-0.5 rounded-full shadow tracking-wide">
                {t('nightStartBadge')}
              </span>
            </div>
          )}
          <div className="absolute left-1/2 -translate-x-1/2 -bottom-40 z-10">
            <img
              src={isCoOrg ? '/logos/both.png' : brevet.organizerLogo}
              alt={isCoOrg ? t('coOrganizedAlt') : brevet.organizer}
              className="w-40 h-40 object-contain rounded-full border-2 border-white/10 drop-shadow-2xl bg-[#0A1628]"
              onError={(e) => { (e.target as HTMLImageElement).src = '/logos/000000.png'; }}
            />
          </div>
        </div>

        {/* ── TITLE ── */}
        <div className="mt-10 mb-8 text-center">
          {isCoOrg ? (
            <p className="text-cyan-400 text-sm font-bold mb-1">{t('coOrganized')}</p>
          ) : brevet.organizer ? (
            <p className="text-white/40 text-sm mb-2">{brevet.organizer}</p>
          ) : null}
          <div className="flex items-center justify-center gap-4 mb-3">
            <h1 className="text-3xl font-bold text-white leading-tight">{brevet.title}</h1>
            <span className="bg-cyan-500/10 text-cyan-400 text-sm font-bold px-4 py-2 rounded-full border border-cyan-500/20 shrink-0">
              {brevet.distance}km
            </span>
          </div>
          <div className="flex flex-wrap justify-center gap-4 text-white/50 text-sm">
            {startDate && (
              <span>📅 {startDate.toLocaleDateString(dateLocale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            )}
            {startDate && (
              <span>🕐 {startDate.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })}</span>
            )}
            <span>🏷️ {brevet.certification} {brevetTypeLabel(brevet.type, isHarCert(brevet.certification))}</span>
            {brevet.entryCost > 0 && (
              <span className="text-emerald-400 bg-emerald-500/10 border border-emerald-500/25
                px-3 py-1 rounded-full text-xs font-bold">
                💶 {brevet.entryCost}€ {t('entryCostLabel')}
              </span>
            )}
            {brevet.hasMedal && (
              <span className="text-amber-400 bg-amber-500/10 border border-amber-500/25
                px-3 py-1 rounded-full text-xs font-bold">
                🏅 {t('medalLabel')}{brevet.medalCost > 0 ? ` (+${brevet.medalCost}€)` : ''}
              </span>
            )}
            {brevet.allowPreRide && (
              <span className="text-indigo-400 bg-indigo-500/10 border border-indigo-500/25
                px-3 py-1 rounded-full text-xs font-bold">
                🌙 Pre-ride
              </span>
            )}
            {brevet.allowPostRide && (
              <span className="text-orange-400 bg-orange-500/10 border border-orange-500/25
                px-3 py-1 rounded-full text-xs font-bold">
                🌆 Post-ride
              </span>
            )}
          </div>
        </div>

        {/* ── STATS ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
          <div className="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-400">{brevet.distance}</div>
            <div className="text-white/40 text-xs mt-1">{t('statKm')}</div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-400">{brevet.ascent > 0 ? brevet.ascent.toLocaleString() : '—'}</div>
            <div className="text-white/40 text-xs mt-1">{t('statAscent')}</div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-400">{brevet.duration}</div>
            <div className="text-white/40 text-xs mt-1">{t('statTimeLimit')}</div>
          </div>
          <div className="rounded-xl p-4 text-center" style={{ backgroundColor: brevet.difficultyColor + '15', border: `1px solid ${brevet.difficultyColor}30` }}>
            <div className="text-2xl font-bold" style={{ color: brevet.difficultyColor }}>{brevet.difficultyEmoji}</div>
            <div className="text-xs mt-1 font-bold" style={{ color: brevet.difficultyColor }}>{t(brevet.difficultyLabel)}</div>
          </div>
        </div>

        {/* ── ROUTE ── */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
          <h2 className="text-white font-bold text-lg mb-4">{t('routeHeading')}</h2>
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <span className="text-green-400 text-lg">🟢</span>
              <div><div className="text-white/40 text-xs">{t('start')}</div>
                <div className="text-white text-sm font-medium">{brevet.start || '—'}</div></div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-red-400 text-lg">🔴</span>
              <div><div className="text-white/40 text-xs">{t('finish')}</div>
                <div className="text-white text-sm font-medium">{brevet.finish || brevet.start || '—'}</div></div>
            </div>
          </div>
          {brevet.gpxUrl && (
            <div className="mt-6">
              <BrevetMap gpxUrl={brevet.gpxUrl} startCoords={brevet.startCoords}
                finishCoords={brevet.finishCoords} controls={brevet.controls}
                scrubberKm={scrubberKm} startDate={startDate ?? undefined} pois={resupplyPins} />
            </div>
          )}
          {gpxUpdatedAt && (
            gpxUpdatedRecently ? (
              <div className="mt-3 inline-flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold px-3 py-1.5 rounded-full self-start">
                {t('routeUpdatedRecent', { date: gpxUpdatedAt.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) })}
              </div>
            ) : (
              <div className="mt-3 text-white/40 text-xs">
                🗺️ {t('routeUpdated', { date: gpxUpdatedAt.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) })}
              </div>
            )
          )}
          <div className="flex gap-3 mt-6">
            {brevet.gpxUrl && (
              <button
                onClick={async () => {
                  try {
                    const res = await fetch(brevet.gpxUrl);
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${brevet.title.replace(/\s+/g, '_')}.gpx`;
                    a.click();
                    URL.revokeObjectURL(url);
                  } catch {
                    window.open(brevet.gpxUrl, '_blank');
                  }
                }}
                className="flex-1 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-sm font-bold py-3 rounded-xl text-center transition-colors">
                {t('gpxButton')}
              </button>
            )}
            {brevet.externalRegistration ? (
              <a href={brevet.externalRegistration} target="_blank" rel="noopener noreferrer"
                className="flex-1 bg-cyan-500 hover:bg-cyan-400 text-black text-sm font-bold py-3 rounded-xl text-center transition-colors">
                {t('registerButton')}
              </a>
            ) : (
              <button onClick={() => { document.getElementById('registration-section')?.scrollIntoView({ behavior: 'smooth' }); }}
                className="flex-1 bg-cyan-500/30 text-cyan-300/60 text-sm font-bold py-3 rounded-xl text-center cursor-default">
                {t('registerDisabled')}
              </button>
            )}
          </div>
        </div>

        {/* ── DAYLIGHT SECTION ── */}
        {startDate && brevet.startCoords && (
          <DaylightSection
            startCoords={brevet.startCoords}
            startDate={startDate}
            distanceKm={brevet.distance}
          />
        )}

        {/* ── RESUPPLY STOPS ── */}
        {brevet.gpxUrl && (
          <ResupplySection brevetId={id} gpxUrl={brevet.gpxUrl} onPins={setResupplyPins} />
        )}

{/* ── WEATHER STRIP ── */}
{startDate && brevet.gpxUrl && (
  <WeatherStrip
    gpxUrl={brevet.gpxUrl}
    startDate={startDate}
    distanceKm={brevet.distance}
    controls={brevet.controls}
  />
)}
        {/* ── CONTROL POINTS ── */}
        {brevet.controls.length > 0 && (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
            <h2 className="text-white font-bold text-lg mb-4">{t('controlPointsHeading')}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-white/40 text-xs border-b border-white/10">
                    <th className="text-left pb-3">{t('thCP')}</th><th className="text-left pb-3">{t('thName')}</th>
                    <th className="text-center pb-3">{t('thKm')}</th><th className="text-center pb-3">{t('thOpen')}</th>
                    <th className="text-center pb-3">{t('thClose')}</th><th className="text-center pb-3">{t('thType')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-white/5">
                    <td className="py-3 text-cyan-400 font-bold">START</td>
                    <td className="py-3">{brevet.startCoords ? (
                      <a href={`https://www.google.com/maps?q=${brevet.startCoords}`} target="_blank" rel="noopener noreferrer"
                        className="text-white hover:text-cyan-400 transition-colors flex items-center gap-1">
                        {brevet.start} <span className="text-white/30 text-xs">📍</span></a>
                    ) : <span className="text-white">{brevet.start}</span>}</td>
                    <td className="py-3 text-center text-white/60">0</td>
                    <td className="py-3 text-center text-green-400">
                      {startDate ? startDate.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                    <td className="py-3 text-center text-orange-400">{startDate ? getCloseTime(0, startDate, dateLocale) : '—'}</td>
                    <td className="py-3 text-center">
                      <span className="text-xs bg-cyan-500/10 text-cyan-400 px-2 py-1 rounded-full">{t('startRow')}</span>
                    </td>
                  </tr>
                  {brevet.controls.map((cp, i) => (
                    <tr key={i} className="border-b border-white/5">
                      <td className="py-3 text-cyan-400 font-bold">CP{i + 1}</td>
                      <td className="py-3">{cp.lat && cp.lng ? (
                        <a href={`https://www.google.com/maps?q=${cp.lat},${cp.lng}`} target="_blank" rel="noopener noreferrer"
                          className="text-white hover:text-cyan-400 transition-colors flex items-center gap-1">
                          {cp.name} <span className="text-white/30 text-xs">📍</span></a>
                      ) : <span className="text-white">{cp.name}</span>}</td>
                      <td className="py-3 text-center text-white/60">{cp.km}</td>
                      <td className="py-3 text-center text-green-400">{startDate ? getOpenTime(cp.km, startDate, dateLocale) : '—'}</td>
                      <td className="py-3 text-center text-orange-400">{startDate ? getCloseTime(cp.km, startDate, dateLocale) : '—'}</td>
                      <td className="py-3 text-center">
                        <span className={`text-xs px-2 py-1 rounded-full ${cp.isManned ? 'bg-orange-500/10 text-orange-400' : 'bg-white/5 text-white/40'}`}>
                          {cp.isManned ? t('manned') : t('selfCheck')}
                        </span>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-3 text-amber-400 font-bold">FINISH</td>
                    <td className="py-3">{brevet.finishCoords ? (
                      <a href={`https://www.google.com/maps?q=${brevet.finishCoords}`} target="_blank" rel="noopener noreferrer"
                        className="text-white hover:text-cyan-400 transition-colors flex items-center gap-1">
                        {brevet.finish || brevet.start} <span className="text-white/30 text-xs">📍</span></a>
                    ) : <span className="text-white">{brevet.finish || brevet.start}</span>}</td>
                    <td className="py-3 text-center text-white/60">{brevet.distance}</td>
                    <td className="py-3 text-center text-green-400">—</td>
                    <td className="py-3 text-center text-orange-400">{startDate ? getCloseTime(brevet.distance, startDate, dateLocale) : '—'}</td>
                    <td className="py-3 text-center">
                      <span className="text-xs bg-amber-500/10 text-amber-400 px-2 py-1 rounded-full">{t('finishRow')}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── DESCRIPTION ── */}
        {brevet.description && (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
            <h2 className="text-white font-bold text-lg mb-4">{t('descriptionHeading')}</h2>
            <p className="text-white/60 text-sm leading-relaxed whitespace-pre-line">{linkifyText(brevet.description)}</p>
          </div>
        )}

{/* ── ELEVATION & CLIMBS ── */}
        {brevet.gpxUrl && (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
            <details>
              <summary className="flex items-center justify-between cursor-pointer list-none">
                <h2 className="text-white font-bold text-lg">{t('elevationHeading')}</h2>
                <span className="text-cyan-400 text-xs border border-cyan-500/30
                  bg-cyan-500/10 px-3 py-1.5 rounded-xl font-bold select-none">
                  {t('toggleShow')}
                </span>
              </summary>
              <div className="mt-4">
                <ElevationChart gpxUrl={brevet.gpxUrl} climbProfile={brevet.climbProfile}
                  storedAscent={brevet.ascent} scrubberKm={scrubberKm} onScrub={handleScrub} />
              </div>
            </details>
          </div>
        )}

        {/* ── REGISTRATION ── */}
        {/* TODO: Υλοποίηση εσωτερικής εγγραφής στο site (φόρμα, αποθήκευση στη Firestore,
            email επιβεβαίωσης, λίστα συμμετεχόντων για διοργανωτή). Προς το παρόν χρησιμοποιείται
            εξωτερικός σύνδεσμος εγγραφής (extra.registration στη Firebase). */}
        <div id="registration-section" className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
          <h2 className="text-white font-bold text-lg mb-4">{t('registrationHeading')}</h2>
          {brevet.externalRegistration ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-white/60 text-sm">
                {t('registrationViaOrganizer')}
              </p>
              <a
                href={brevet.externalRegistration}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold px-8 py-3 rounded-full text-sm transition-colors whitespace-nowrap"
              >
                {t('registerExternalLink')}
              </a>
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-white/40 text-sm">
                {t('registrationDirect')}
              </p>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
