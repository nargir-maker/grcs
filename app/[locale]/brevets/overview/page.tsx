'use client';

// ── /brevets/overview ────────────────────────────────────────────────────────
// One map showing every 2026 brevet route at once, color-coded by distance,
// with a clickable route list that highlights a single route on the map.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { db } from '@/app/lib/firebase';
import { collection, getDocs, query, where, documentId } from 'firebase/firestore';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import { TILE_STYLES, DEFAULT_STYLE, TileSwitcher } from '@/app/components/BrevetMap';
import { getPublicMembers, type RawMemberDoc } from '@/app/lib/publicMembersCache';
import { normalizeGpxUrl } from '@/app/lib/gpxDates';

// Same distance→color convention as the mobile app's history chart, kept in
// sync across both platforms.
const DISTANCE_COLORS: { max: number; color: string; label: string }[] = [
  { max: 200,  color: '#1E88E5', label: '200 km' },
  { max: 300,  color: '#43A047', label: '300 km' },
  { max: 400,  color: '#7986CB', label: '400 km' },
  { max: 600,  color: '#EF6C00', label: '600 km' },
  { max: Infinity, color: '#7E57C2', label: '1000+ km' },
];

function colorForDistance(km: number): string {
  return (DISTANCE_COLORS.find(b => km <= b.max) ?? DISTANCE_COLORS[DISTANCE_COLORS.length - 1]).color;
}

type Club = 'lepote' | 'har' | 'both';

interface RouteInfo {
  id: string;
  title: string;
  distance: number;
  start: string;
  gpxUrl: string;
  club: Club;
  organizerId: string;
  coOrganizerId: string;
  certification: string;
  startLat: number | null;
  startLng: number | null;
  date: Date | null;
  coords: [number, number][] | null; // null = not yet fetched, [] = failed
}

// Same Greek-abbreviated-month date parser as /history — history_raw event
// titles are worded slightly differently from the live all_brevets title
// (e.g. "Δέλβινο - 300km στη Β. Ήπειρο" vs "Δέλβινο…300km στη Βόρεια Ήπειρο"),
// so matching on the exact date is far more reliable than matching on title text.
function parseHistDate(dt: string): Date | null {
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
  return null;
}
function sameDay(a: Date | null, b: Date | null): boolean {
  return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Same club-detection rule as RegistrationForm.tsx: a co-organizer means both
// clubs homologate it; otherwise the certification field decides ACP/ΛΕΠΟΤΕ vs HAR.
function deriveClub(certification: string, coOrganizerId: string): Club {
  const cert     = certification.toUpperCase().replaceAll('.', '').trim();
  const hasCoOrg = !!(coOrganizerId && coOrganizerId !== '0');
  const isHAR    = cert.includes('HAR');
  return hasCoOrg ? 'both' : isHAR ? 'har' : 'lepote';
}

// Same asset convention as BrevetCard.tsx / brevets/[id]/page.tsx: a co-organizer
// gets the combined "both.png" badge, otherwise the club decides ACP/ΛΕΠΟΤΕ vs HAR.
function homologationBadge(club: Club, certification: string): { logo: string; label: string } {
  if (club === 'both') return { logo: '/logos/both.png',    label: 'ΛΕ.ΠΟ.Τ.Ε. + HAR' };
  if (club === 'har')  return { logo: '/logos/659999.png',  label: certification || 'H.A.R.' };
  return                       { logo: '/logos/650000.png', label: certification || 'A.C.P.' };
}

const CLUB_FILTERS: { id: 'all' | 'har' | 'lepote'; label: string | null }[] = [
  { id: 'all',    label: null },
  { id: 'lepote', label: 'ΛΕ.ΠΟ.Τ.Ε.' },
  { id: 'har',    label: 'HAR' },
];

function matchesClubFilter(club: Club, filter: 'all' | 'har' | 'lepote'): boolean {
  if (filter === 'all')    return true;
  if (filter === 'har')    return club === 'har'    || club === 'both';
  return club === 'lepote' || club === 'both';
}

// The 13 official Greek administrative regions (Περιφέρειες), north-to-south /
// west-to-east. `id` matches the "name" property in the bundled boundary GeoJSON.
const REGIONS: { id: string; key: string }[] = [
  { id: 'East Macedonia and Thrace', key: 'regionEastMacedoniaThrace' },
  { id: 'Central Macedonia',         key: 'regionCentralMacedonia' },
  { id: 'West Macedonia',            key: 'regionWestMacedonia' },
  { id: 'Epirus',                    key: 'regionEpirus' },
  { id: 'Thessaly',                  key: 'regionThessaly' },
  { id: 'Ionian Islands',            key: 'regionIonianIslands' },
  { id: 'Western Greece',            key: 'regionWesternGreece' },
  { id: 'Central Greece',            key: 'regionCentralGreece' },
  { id: 'Attica',                    key: 'regionAttica' },
  { id: 'Peloponnese',               key: 'regionPeloponnese' },
  { id: 'North Aegean',              key: 'regionNorthAegean' },
  { id: 'South Aegean',              key: 'regionSouthAegean' },
  { id: 'Crete',                     key: 'regionCrete' },
];

function matchesRegionFilter(region: string | null, filter: string): boolean {
  return filter === 'all' || region === filter;
}

// Ray-casting point-in-polygon, GeoJSON [lng,lat] winding, Polygon + MultiPolygon.
function pointInRing(pt: [number, number], ring: [number, number][]): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
function pointInFeature(pt: [number, number], geometry: any): boolean {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const poly of polys) {
    const [outer, ...holes] = poly;
    if (pointInRing(pt, outer) && !holes.some((h: [number, number][]) => pointInRing(pt, h))) return true;
  }
  return false;
}
function distPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function minDistToFeature(pt: [number, number], geometry: any): number {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let min = Infinity;
  for (const poly of polys) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        min = Math.min(min, distPointToSegment(pt[0], pt[1], ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]));
      }
    }
  }
  return min;
}
// Point-in-polygon against the region boundaries, falling back to "nearest region"
// for coastal towns that sit just outside the (simplified) coastline.
function classifyRegion(lat: number, lng: number, geo: any): string | null {
  if (!geo) return null;
  const pt: [number, number] = [lng, lat];
  for (const f of geo.features) {
    if (pointInFeature(pt, f.geometry)) return f.properties.name;
  }
  let best: string | null = null, bestDist = Infinity;
  for (const f of geo.features) {
    const d = minDistToFeature(pt, f.geometry);
    if (d < bestDist) { bestDist = d; best = f.properties.name; }
  }
  return best;
}

// Keep each polyline light — an overview map doesn't need full GPS precision.
function decimate<T>(arr: T[], maxPoints: number): T[] {
  if (arr.length <= maxPoints) return arr;
  const step = arr.length / maxPoints;
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) out.push(arr[Math.floor(i * step)]);
  out.push(arr[arr.length - 1]);
  return out;
}

async function fetchRouteCoords(gpxUrl: string): Promise<[number, number][]> {
  const res = await fetch(gpxUrl);
  const text = await res.text();
  const gpxDoc = new DOMParser().parseFromString(text, 'text/xml');
  const pts = gpxDoc.querySelectorAll('trkpt');
  const coords: [number, number][] = [];
  pts.forEach(pt => {
    const lat = parseFloat(pt.getAttribute('lat') ?? '0');
    const lng = parseFloat(pt.getAttribute('lon') ?? '0');
    if (lat && lng) coords.push([lat, lng]);
  });
  return decimate(coords, 400);
}

export default function BrevetsOverviewPage() {
  const t = useTranslations('brevetsOverview');
  const mapDivRef      = useRef<HTMLDivElement>(null);
  const mapRef         = useRef<any>(null);
  const LRef           = useRef<any>(null);
  const tileLayerRef   = useRef<any>(null);
  const polylinesRef   = useRef<Record<string, { line: any; casing: any }>>({});
  const fetchStartedRef = useRef(false);
  const fittedRef      = useRef(false);
  const prevFilterRef  = useRef('all|all');

  // Follows the brevets list page's year filter via ?year=, same convention as
  // that page's own organizer-filter query param; falls back to the current year.
  const [year, setYear] = useState<number>(() => {
    if (typeof window === 'undefined') return new Date().getFullYear();
    const y = parseInt(new URLSearchParams(window.location.search).get('year') ?? '');
    return y || new Date().getFullYear();
  });
  const yearOptions = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() + 1 - i);

  const [routes, setRoutes]       = useState<RouteInfo[]>([]);
  const [pending, setPending]     = useState(0);
  const [mapReady, setMapReady]   = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [docsLoaded, setDocsLoaded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clubFilter, setClubFilter] = useState<'all' | 'har' | 'lepote'>('all');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [regionGeo, setRegionGeo] = useState<any>(null);
  const [activeStyle, setActiveStyle] = useState<string>(DEFAULT_STYLE);
  const [clubNames, setClubNames] = useState<Record<string, string>>({});
  const [publicMembers, setPublicMembers] = useState<RawMemberDoc[] | null>(null);

  const enabled = usePageEnabled('brevets-overview');

  // Same source as /history and /results: each public member's stats.history_raw
  // JSON blob lists the brevets they've completed. Fetched once and matched
  // client-side against the selected route's title — this is the actual
  // "results" data (who finished), as opposed to pre-event registrations.
  useEffect(() => {
    let cancelled = false;
    getPublicMembers().then(docs => { if (!cancelled) setPublicMembers(docs); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Region-boundary GeoJSON for the geo filter — fetched once as a static asset,
  // not bundled into the JS, since it's only needed on this page.
  useEffect(() => {
    let cancelled = false;
    fetch('/data/greece-regions.geojson')
      .then(res => res.json())
      .then(data => { if (!cancelled) setRegionGeo(data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Classify each route's start point into a region once the boundaries are loaded.
  const regionByRouteId = useMemo(() => {
    const map: Record<string, string | null> = {};
    if (!regionGeo) return map;
    for (const r of routes) {
      if (r.startLat === null || r.startLng === null) { map[r.id] = null; continue; }
      map[r.id] = classifyRegion(r.startLat, r.startLng, regionGeo);
    }
    return map;
  }, [routes, regionGeo]);

  function matchesFilters(r: RouteInfo): boolean {
    return matchesClubFilter(r.club, clubFilter) && matchesRegionFilter(regionByRouteId[r.id] ?? null, regionFilter);
  }

  // Results (who actually rode it) for the selected brevet, matched by date +
  // distance against each public member's history_raw — same source /history
  // and /results use. Matching on date rather than title text, since the
  // historical record's wording can differ from the live brevet title (e.g.
  // "Δέλβινο - 300km στη Β. Ήπειρο" vs "Δέλβινο…300km στη Βόρεια Ήπειρο").
  // Only covers brevets that have already happened and whose riders have a
  // public profile, so most upcoming/unrun brevets will legitimately show no data.
  const routeParticipants = useMemo(() => {
    const route = selectedId ? routes.find(r => r.id === selectedId) : null;
    if (!route || !route.date || !publicMembers) return null;
    const names: string[] = [];
    for (const m of publicMembers) {
      let hist: Record<string, any> = {};
      try {
        const h = m.stats?.history_raw;
        if (h) { const p = JSON.parse(h); hist = p.history ?? p; }
      } catch { continue; }
      for (const yd of Object.values(hist)) {
        for (const ev of ((yd as any).events ?? [])) {
          const evDate = parseHistDate((ev.dt ?? '').toString());
          if (sameDay(evDate, route.date) && Number(ev.d) === route.distance) {
            const first = (m.name_el ?? '').toString().trim();
            const lastInitial = (m.surname_el ?? '').toString().trim().charAt(0);
            if (first) names.push(lastInitial ? `${first} ${lastInitial}.` : first);
          }
        }
      }
    }
    names.sort((a, b) => a.localeCompare(b, 'el'));
    return { count: names.length, names };
  }, [selectedId, routes, publicMembers]);

  // Fetch all {year}_* brevet docs (doc IDs are "{year}_{startCity}_{km}_{organizerId}")
  useEffect(() => {
    let cancelled = false;

    // Reset for the newly selected year — clear any routes/polylines left over
    // from the previous year before fetching.
    setDocsLoaded(false);
    setRoutes([]);
    setSelectedId(null);
    fetchStartedRef.current = false;
    fittedRef.current = false;
    const map = mapRef.current;
    if (map) {
      Object.values(polylinesRef.current).forEach(({ line, casing }) => {
        map.removeLayer(line);
        map.removeLayer(casing);
      });
    }
    polylinesRef.current = {};

    (async () => {
      const [snap, clubsSnap] = await Promise.all([
        getDocs(query(
          collection(db, 'all_brevets'),
          where(documentId(), '>=', `${year}_`),
          where(documentId(), '<', `${year + 1}_`),
        )),
        getDocs(collection(db, 'clubs')),
      ]);
      const names: Record<string, string> = {};
      clubsSnap.forEach(doc => {
        const d = doc.data();
        names[doc.id] = d.CLUB_NAME_SHORT_EN || d.CLUB_NAME_SHORT_GR || doc.id;
      });
      const list: RouteInfo[] = [];
      snap.forEach(doc => {
        const d = doc.data();
        const info  = d.info  || {};
        const route = d.route || {};
        const gpxUrl = normalizeGpxUrl(route.gpxUrl?.toString() ?? '');
        if (!gpxUrl) return;
        const certification = info.certification?.toString() ?? '';
        const coOrganizerId = info.coOrganizerId?.toString() ?? '';
        const [startLatStr, startLngStr] = (route.startCoords?.toString() ?? '').split(',');
        const startLat = parseFloat(startLatStr);
        const startLng = parseFloat(startLngStr);
        let date: Date | null = null;
        try {
          const d2 = new Date((info.date?.toString() ?? '').split('+')[0]);
          if (!isNaN(d2.getTime())) date = d2;
        } catch {}
        list.push({
          id:       doc.id,
          title:    info.title?.toString() ?? doc.id,
          distance: parseInt(info.distance?.toString() ?? '0') || 0,
          start:    route.start?.toString() ?? '',
          gpxUrl,
          club:     deriveClub(certification, coOrganizerId),
          organizerId: info.organizerId?.toString() ?? '',
          coOrganizerId,
          certification,
          startLat: Number.isFinite(startLat) ? startLat : null,
          startLng: Number.isFinite(startLng) ? startLng : null,
          date,
          coords:   null,
        });
      });
      list.sort((a, b) => a.distance - b.distance || a.title.localeCompare(b.title, 'el'));
      if (!cancelled) { setRoutes(list); setClubNames(names); setDocsLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [year]);

  // Init the Leaflet map once
  useEffect(() => {
    if (!mapDivRef.current || mapRef.current) return;
    let destroyed = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (destroyed || !mapDivRef.current) return;
      delete (L.Icon.Default.prototype as any)._getIconUrl;
      const map = L.map(mapDivRef.current, { zoomControl: true }).setView([38.5, 23.0], 7);
      const defaultTile = TILE_STYLES.find(s => s.id === DEFAULT_STYLE) ?? TILE_STYLES[0];
      tileLayerRef.current = L.tileLayer(defaultTile.url, {
        attribution: defaultTile.attribution, maxZoom: defaultTile.maxZoom,
      }).addTo(map);
      LRef.current   = L;
      mapRef.current = map;
      setMapReady(true);
    })();
    return () => {
      destroyed = true;
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
    };
  }, [enabled]);

  // Kick off GPX fetches once, after the doc list arrives
  useEffect(() => {
    if (!docsLoaded || fetchStartedRef.current || routes.length === 0) return;
    fetchStartedRef.current = true;
    setPending(routes.length);
    routes.forEach(r => {
      fetchRouteCoords(r.gpxUrl)
        .then(coords => setRoutes(prev => prev.map(p => p.id === r.id ? { ...p, coords } : p)))
        .catch(() => setRoutes(prev => prev.map(p => p.id === r.id ? { ...p, coords: [] } : p)))
        .finally(() => setPending(c => c - 1));
    });
  }, [docsLoaded, routes]);

  // Draw each route's polyline as its GPX arrives
  useEffect(() => {
    if (!mapReady) return;
    const L = LRef.current, map = mapRef.current;
    if (!L || !map) return;

    routes.forEach(r => {
      if (!r.coords || r.coords.length === 0 || polylinesRef.current[r.id]) return;
      // A dark casing drawn under each colored line — same trick transit maps
      // use to keep routes readable against busy/light basemaps without
      // needing to make the line itself thick (which gets blurry when zoomed out).
      const casing = L.polyline(r.coords, {
        color: '#0A1628', weight: 5, opacity: 0.35, interactive: false,
      }).addTo(map);
      const pl = L.polyline(r.coords, {
        color: colorForDistance(r.distance), weight: 2.5, opacity: 0.85,
      }).addTo(map);
      pl.bindTooltip(`${r.title} — ${r.distance} km`, { sticky: true });
      pl.on('click', () => setSelectedId(prev => prev === r.id ? null : r.id));
      polylinesRef.current[r.id] = { line: pl, casing };
    });

    if (!fittedRef.current && pending === 0 && Object.keys(polylinesRef.current).length > 0) {
      fittedRef.current = true;
      const group = L.featureGroup(Object.values(polylinesRef.current).map(p => p.line));
      map.fitBounds(group.getBounds(), { padding: [20, 20] });
    }
  }, [routes, mapReady, pending]);

  // Highlight the selected route, dim the rest
  useEffect(() => {
    const L = LRef.current, map = mapRef.current;
    if (!L || !map) return;
    Object.entries(polylinesRef.current).forEach(([id, { line, casing }]) => {
      if (selectedId === null) {
        line.setStyle({ opacity: 0.85, weight: 2.5 });
        casing.setStyle({ opacity: 0.35, weight: 5 });
      } else if (id === selectedId) {
        line.setStyle({ opacity: 1, weight: 5 });
        casing.setStyle({ opacity: 0.45, weight: 8 });
        casing.bringToFront();
        line.bringToFront();
      } else {
        line.setStyle({ opacity: 0.12, weight: 2 });
        casing.setStyle({ opacity: 0.05, weight: 3.5 });
      }
    });
    if (selectedId) {
      const pl = polylinesRef.current[selectedId]?.line;
      if (pl) map.fitBounds(pl.getBounds(), { padding: [40, 40] });
    }
  }, [selectedId]);

  // Show only the routes matching the club + region filters (combined with AND);
  // drop the selection if it falls outside the current filters.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const routeById = new Map(routes.map(r => [r.id, r]));
    Object.entries(polylinesRef.current).forEach(([id, { line, casing }]) => {
      const r = routeById.get(id);
      const visible = !r || matchesFilters(r);
      const onMap = map.hasLayer(line);
      if (visible && !onMap) { casing.addTo(map); line.addTo(map); }
      if (!visible && onMap) { map.removeLayer(line); map.removeLayer(casing); }
    });
    if (selectedId) {
      const r = routeById.get(selectedId);
      if (r && !matchesFilters(r)) setSelectedId(null);
    }
  }, [clubFilter, regionFilter, regionByRouteId, routes, selectedId]);

  // Re-fit the map to whatever's visible, but only on an actual filter change
  // — not on every GPX arrival, which would otherwise re-zoom constantly.
  useEffect(() => {
    const L = LRef.current, map = mapRef.current;
    if (!L || !map) return;
    const key = `${clubFilter}|${regionFilter}`;
    if (prevFilterRef.current === key) return;
    prevFilterRef.current = key;
    const visiblePls = Object.values(polylinesRef.current).map(p => p.line).filter((pl: any) => map.hasLayer(pl));
    if (visiblePls.length > 0) {
      const group = L.featureGroup(visiblePls);
      map.fitBounds(group.getBounds(), { padding: [20, 20] });
    }
  }, [clubFilter, regionFilter]);

  // Esc exits fullscreen; lock page scroll while fullscreen is open
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsFullscreen(false); };
    window.addEventListener('keydown', handler);
    const prevOverflow = document.body.style.overflow;
    if (isFullscreen) document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handler);
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Leaflet needs a nudge once its container's size actually changes
  useEffect(() => {
    const id = setTimeout(() => mapRef.current?.invalidateSize(), 60);
    return () => clearTimeout(id);
  }, [isFullscreen]);

  if (enabled === null) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (enabled === false) return <ComingSoon label={t('comingSoonLabel')} />;

  const filteredRoutes = routes.filter(matchesFilters);
  const anyFilterActive = clubFilter !== 'all' || regionFilter !== 'all';
  const grouped = DISTANCE_COLORS.map(bucket => ({
    ...bucket,
    routes: filteredRoutes.filter(r => colorForDistance(r.distance) === bucket.color),
  })).filter(b => b.routes.length > 0);

  const selectedRoute = selectedId ? routes.find(r => r.id === selectedId) ?? null : null;
  const isCoOrg = !!(selectedRoute && selectedRoute.coOrganizerId && selectedRoute.coOrganizerId !== '0');
  const organizerLogo = isCoOrg ? '/logos/both.png' : `/logos/${selectedRoute?.organizerId}.png`;
  const organizerName = isCoOrg ? t('coOrganized') : (clubNames[selectedRoute?.organizerId ?? ''] ?? selectedRoute?.organizerId ?? '');
  const badge = selectedRoute ? homologationBadge(selectedRoute.club, selectedRoute.certification) : null;

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css" />

      <div className="max-w-7xl mx-auto">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/brevets" className="text-cyan-400/70 text-xs font-bold no-underline hover:text-cyan-400">
              {t('backToCalendar')}
            </Link>
            <h1 className="text-3xl font-bold text-white mt-2 mb-1">
              {t('heading', { year })}
            </h1>
            <p className="text-white/50 text-sm">
              {routes.length > 0
                ? `${t('brevetsCount', { count: anyFilterActive ? filteredRoutes.length : routes.length })} · ${pending > 0 ? t('loadingProgress', { loaded: routes.length - pending, total: routes.length }) : t('allLoaded')}`
                : t('loadingRoutes')}
            </p>
          </div>
        </div>

        <div
          className={isFullscreen ? 'fixed inset-0 z-50 bg-[#0A1628]' : 'flex flex-col lg:flex-row gap-4'}
        >
          {/* ── Route list ── */}
          <div
            className={
              isFullscreen
                ? 'absolute top-20 left-4 bottom-4 z-10 w-72 rounded-2xl border border-white/10 overflow-hidden flex flex-col shadow-2xl backdrop-blur-md'
                : 'lg:w-72 shrink-0 rounded-2xl border border-white/10 overflow-hidden flex flex-col'
            }
            style={{
              background: isFullscreen ? 'rgba(10,22,40,0.72)' : 'rgba(255,255,255,0.03)',
              maxHeight: isFullscreen ? undefined : 640,
            }}
          >
            {/* ── Year filter ── */}
            <div className="flex items-center gap-1 p-2 border-b border-white/10 flex-wrap">
              {yearOptions.map(y => (
                <button
                  key={y}
                  onClick={() => {
                    setYear(y);
                    const params = new URLSearchParams(window.location.search);
                    params.set('year', String(y));
                    window.history.replaceState({}, '', `?${params.toString()}`);
                  }}
                  className="flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors"
                  style={{
                    background: year === y ? 'rgba(6,182,212,0.2)' : 'transparent',
                    color:      year === y ? '#06b6d4' : 'rgba(255,255,255,0.5)',
                  }}
                >
                  {y}
                </button>
              ))}
            </div>

            {/* ── Club filter ── */}
            <div className="flex items-center gap-1 p-2 border-b border-white/10">
              {CLUB_FILTERS.map(f => (
                <button
                  key={f.id}
                  onClick={() => setClubFilter(f.id)}
                  className="flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors"
                  style={{
                    background: clubFilter === f.id ? 'rgba(6,182,212,0.2)' : 'transparent',
                    color:      clubFilter === f.id ? '#06b6d4' : 'rgba(255,255,255,0.5)',
                  }}
                >
                  {f.label ?? t('filterAll')}
                </button>
              ))}
            </div>

            {/* ── Region filter ── */}
            <div className="flex flex-wrap gap-1 p-2 border-b border-white/10">
              <button
                onClick={() => setRegionFilter('all')}
                className="px-2 py-1 rounded-lg text-[10px] font-bold transition-colors"
                style={{
                  background: regionFilter === 'all' ? 'rgba(6,182,212,0.2)' : 'transparent',
                  color:      regionFilter === 'all' ? '#06b6d4' : 'rgba(255,255,255,0.5)',
                }}
              >
                {t('allRegions')}
              </button>
              {REGIONS.map(reg => (
                <button
                  key={reg.id}
                  onClick={() => setRegionFilter(prev => prev === reg.id ? 'all' : reg.id)}
                  className="px-2 py-1 rounded-lg text-[10px] font-bold transition-colors"
                  style={{
                    background: regionFilter === reg.id ? 'rgba(6,182,212,0.2)' : 'transparent',
                    color:      regionFilter === reg.id ? '#06b6d4' : 'rgba(255,255,255,0.5)',
                  }}
                >
                  {t(reg.key)}
                </button>
              ))}
            </div>

            {selectedId && (
              <button
                onClick={() => setSelectedId(null)}
                className="text-xs font-bold px-4 py-3 text-left text-cyan-400 hover:bg-cyan-500/10 border-b border-white/10"
              >
                {t('clearSelection')}
              </button>
            )}
            <div className="overflow-y-auto flex-1">
              {grouped.map(bucket => (
                <div key={bucket.label}>
                  <div
                    className="sticky top-0 flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wide"
                    style={{ background: isFullscreen ? 'rgba(10,22,40,0.85)' : 'rgba(10,22,40,0.92)', color: bucket.color }}
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: bucket.color }} />
                    {bucket.label}
                    <span className="text-white/30 font-normal normal-case">({bucket.routes.length})</span>
                  </div>
                  {bucket.routes.map(r => (
                    <button
                      key={r.id}
                      onClick={() => setSelectedId(prev => prev === r.id ? null : r.id)}
                      className="w-full text-left px-4 py-2 text-xs border-b border-white/5 transition-colors"
                      style={{
                        background: selectedId === r.id ? 'rgba(6,182,212,0.15)' : 'transparent',
                        color:      selectedId === r.id ? '#fff' : 'rgba(255,255,255,0.6)',
                      }}
                    >
                      <div className="font-semibold truncate">{r.title}</div>
                      <div className="text-white/35 truncate">{r.start}</div>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* ── Map ── */}
          <div
            className={
              isFullscreen
                ? 'absolute inset-0'
                : 'flex-1 relative rounded-2xl overflow-hidden border border-white/10'
            }
            style={{ height: isFullscreen ? '100%' : 640, isolation: 'isolate' }}
          >
            <div ref={mapDivRef} style={{ height: '100%', width: '100%' }} />

            <div className="absolute top-3 right-3 z-[1000] flex items-center gap-2">
              <TileSwitcher
                activeId={activeStyle}
                mapInstanceRef={mapRef}
                tileLayerRef={tileLayerRef}
                LRef={LRef}
                onSwitch={setActiveStyle}
              />

              <button
                onClick={() => setIsFullscreen(f => !f)}
                title={isFullscreen ? t('fullscreenExitTitle') : t('fullscreenEnterTitle')}
                className="flex items-center gap-1.5 px-2.5 py-1.5
                  rounded-lg text-xs font-bold border backdrop-blur-sm transition-all hover:brightness-110"
                style={{ backgroundColor: 'rgba(10,22,40,0.85)', borderColor: 'rgba(6,182,212,0.4)', color: '#06b6d4' }}
              >
                {isFullscreen ? (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none"
                    viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round"
                      d="M9 9L4 4m0 0h5m-5 0v5M15 9l5-5m0 0h-5m5 0v5M9 15l-5 5m0 0h5m-5 0v-5M15 15l5 5m0 0h-5m5 0v-5" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none"
                    viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round"
                      d="M4 8V4m0 0h4M4 4l5 5M20 8V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5M20 16v4m0 0h-4m4 0l-5-5" />
                  </svg>
                )}
                {isFullscreen ? t('fullscreenExit') : t('fullscreenEnter')}
              </button>
            </div>

            {selectedRoute && badge && (
              <div className="absolute top-16 right-3 z-[1000] flex flex-col gap-2" style={{ width: 232 }}>
                <div
                  className="rounded-lg border backdrop-blur-sm px-3 py-2 space-y-2"
                  style={{ backgroundColor: 'rgba(10,22,40,0.85)', borderColor: 'rgba(6,182,212,0.4)' }}
                >
                  <div className="flex items-center gap-2">
                    <img loading="lazy"
                      src={organizerLogo}
                      alt={organizerName}
                      width={56}
                      height={56}
                      className="rounded-full object-cover shrink-0"
                      style={{ width: 56, height: 56 }}
                      onError={(e) => { (e.target as HTMLImageElement).src = '/logos/000000.png'; }}
                    />
                    <div className="leading-tight">
                      <div className="text-[10px] font-bold text-white/40 uppercase tracking-wide">{t('organizerLabel')}</div>
                      <div className="text-xs font-semibold text-white truncate max-w-[160px]">{organizerName}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <img loading="lazy"
                      src={badge.logo}
                      alt={badge.label}
                      width={56}
                      height={56}
                      className="rounded-full object-cover shrink-0"
                      style={{ width: 56, height: 56 }}
                      onError={(e) => { (e.target as HTMLImageElement).src = '/logos/000000.png'; }}
                    />
                    <div className="leading-tight">
                      <div className="text-[10px] font-bold text-white/40 uppercase tracking-wide">{t('certifyingBodyLabel')}</div>
                      <div className="text-xs font-semibold text-white truncate max-w-[160px]">{badge.label}</div>
                    </div>
                  </div>
                </div>

                {/* ── Participants ── */}
                <div
                  className="rounded-lg border backdrop-blur-sm px-3 py-2"
                  style={{ backgroundColor: 'rgba(10,22,40,0.85)', borderColor: 'rgba(6,182,212,0.4)' }}
                >
                  <div className="text-[10px] font-bold text-white/40 uppercase tracking-wide mb-1">{t('participantsLabel')}</div>
                  {!publicMembers ? (
                    <div className="text-xs text-white/40">{t('loadingEllipsis')}</div>
                  ) : !routeParticipants || routeParticipants.count === 0 ? (
                    <div className="text-xs text-white/40">{t('noDataAvailable')}</div>
                  ) : (
                    <>
                      <div className="text-xs font-semibold text-cyan-400 mb-1">{t('participantsCount', { count: routeParticipants.count })}</div>
                      <div className="text-[11px] text-white/70 leading-relaxed max-h-48 overflow-y-auto">
                        {routeParticipants.names.map((name, i) => <div key={i}>{name}</div>)}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Legend ── */}
        <div className="flex flex-wrap items-center gap-3 mt-4 text-xs text-white/50">
          <span className="text-white/30 font-semibold">{t('distanceLegendLabel')}</span>
          {DISTANCE_COLORS.map(b => (
            <span key={b.label} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: b.color }} />
              {b.label}
            </span>
          ))}
        </div>

      </div>
    </div>
  );
}
