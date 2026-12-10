'use client';
// app/lib/regions.ts
// Places a brevet in one of the 13 Greek Περιφέρειες from its start coordinates
// (`route.startCoords`, "lat,lng"). Same boundaries and rules as the app's
// RegionService (greek_brevets_tracker/lib/services/region_service.dart):
// point-in-polygon, else the nearest region within 25 km (simplified coastline
// leaves seafront starts like Χαλκίδα or Κιάτο just outside), else none.

import { useSyncExternalStore } from 'react';

/** GeoJSON `properties.name` → translation key (brevetsOverview namespace), in Kallikratis order. */
export const REGIONS: { id: string; key: string }[] = [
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

const MAX_FALLBACK_KM = 25;

type Ring = [number, number][];
type Geometry = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
export interface RegionGeo { features: { properties: { name: string }; geometry: Geometry }[] }

/** "lat,lng" → [lat, lng]; null when empty, malformed or outside a box around Greece. */
export function parseCoords(s: string): [number, number] | null {
  const parts = (s ?? '').split(',');
  if (parts.length !== 2) return null;
  const lat = parseFloat(parts[0]), lng = parseFloat(parts[1]);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  if (lat < 33 || lat > 43 || lng < 18 || lng > 31) return null;
  return [lat, lng];
}

function polygons(g: Geometry): Ring[][] {
  return g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Distance to the outer rings' nearest edge in km (equirectangular).
function distanceKm(x: number, y: number, g: Geometry): number {
  const kx = 111.32 * Math.cos((y * Math.PI) / 180), ky = 110.57;
  let best = Infinity;
  for (const poly of polygons(g)) {
    const r = poly[0];
    for (let i = 0; i < r.length - 1; i++) {
      const ax = (r[i][0] - x) * kx, ay = (r[i][1] - y) * ky;
      const bx = (r[i + 1][0] - x) * kx, by = (r[i + 1][1] - y) * ky;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

/** GeoJSON region name for a point, or null. */
export function classifyRegion(lat: number, lng: number, geo: RegionGeo | null): string | null {
  if (!geo) return null;
  for (const f of geo.features) {
    for (const [outer, ...holes] of polygons(f.geometry)) {
      if (inRing(lng, lat, outer) && !holes.some(h => inRing(lng, lat, h))) return f.properties.name;
    }
  }
  let best: string | null = null, bestKm = Infinity;
  for (const f of geo.features) {
    const d = distanceKm(lng, lat, f.geometry);
    if (d < bestKm) { bestKm = d; best = f.properties.name; }
  }
  return bestKm <= MAX_FALLBACK_KM ? best : null;
}

const cache = new Map<string, string | null>();
/** Region for a "lat,lng" string (memoised per string). */
export function regionForCoords(startCoords: string, geo: RegionGeo | null): string | null {
  if (!geo) return null;
  const hit = cache.get(startCoords);
  if (hit !== undefined) return hit;
  const p = parseCoords(startCoords);
  const r = p ? classifyRegion(p[0], p[1], geo) : null;
  cache.set(startCoords, r);
  return r;
}

// ── Boundaries: a static asset fetched once per tab, on first use ─────────────
let geoData: RegionGeo | null = null;
let geoLoading = false;
const listeners = new Set<() => void>();

function loadGeo() {
  if (geoData || geoLoading) return;
  geoLoading = true;
  fetch('/data/greece-regions.geojson')
    .then(res => res.json())
    .then((data: RegionGeo) => { geoData = data; listeners.forEach(l => l()); })
    .catch(() => { geoLoading = false; });
}

/** The region boundaries, or null until loaded. Pass enabled=false to skip the download. */
export function useRegionGeo(enabled = true): RegionGeo | null {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); if (enabled) loadGeo(); return () => { listeners.delete(cb); }; },
    () => geoData,
    () => null,
  );
}
