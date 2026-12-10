// app/lib/resupply.ts
// Resupply stops along a brevet route — a port of the app's
// RouteResupplyService / ResupplyService (greek_brevets_tracker/lib/services/
// route_resupply_service.dart, resupply_service.dart). Rider information only;
// never control points.
//
// Two sources:
//  • the app's shared copy in Firestore `route_resupply/{key}` (read by the
//    server route /api/brevet-resupply; the rules need Firebase Auth), and
//  • a browser-side Overpass download when there is no shared copy yet. The site
//    never writes the shared copy: that stays the app's job.

export type ResupplyCategory =
  | 'water' | 'cafe' | 'firstAid' | 'bikeRepair' | 'kiosk' | 'supermarket' | 'fuel'
  | 'bakery' | 'restaurant' | 'iceCream' | 'toilets' | 'atm' | 'lodging' | 'camping';

/** Chip order; the first seven are on by default (same as the app). */
export const RESUPPLY_CATEGORIES: { id: ResupplyCategory; color: string; defaultOn: boolean; icon: string }[] = [
  { id: 'water',       color: '#29B6F6', defaultOn: true,  icon: '💧' },
  { id: 'cafe',        color: '#8D6E63', defaultOn: true,  icon: '☕' },
  { id: 'firstAid',    color: '#E53935', defaultOn: true,  icon: '✚' },
  { id: 'bikeRepair',  color: '#FB8C00', defaultOn: true,  icon: '🔧' },
  { id: 'kiosk',       color: '#8E24AA', defaultOn: true,  icon: '🏪' },
  { id: 'supermarket', color: '#43A047', defaultOn: true,  icon: '🛒' },
  { id: 'fuel',        color: '#00897B', defaultOn: true,  icon: '⛽' },
  { id: 'bakery',      color: '#B8860B', defaultOn: false, icon: '🥐' },
  { id: 'restaurant',  color: '#F4511E', defaultOn: false, icon: '🍽️' },
  { id: 'iceCream',    color: '#EC407A', defaultOn: false, icon: '🍦' },
  { id: 'toilets',     color: '#546E7A', defaultOn: false, icon: '🚻' },
  { id: 'atm',         color: '#3949AB', defaultOn: false, icon: '🏧' },
  { id: 'lodging',     color: '#5E35B1', defaultOn: false, icon: '🛏️' },
  { id: 'camping',     color: '#558B2F', defaultOn: false, icon: '⛺' },
];

export interface ResupplyStop {
  id: string;           // "node/123"
  cat: ResupplyCategory;
  kind: string;         // Greek kind label, e.g. "Φαρμακείο"; see kindLabel()
  name: string | null;
  lat: number;
  lng: number;
  km: number;           // km from the GPX start where the route passes closest
  off: number;          // metres off the route
  hours?: string;
  phone?: string;
  website?: string;
}

export interface ResupplyData {
  stops: ResupplyStop[]; // sorted by km; one entry per pass
  totalKm: number;
  fetchedAt: number;     // ms
  source: 'shared' | 'live';
  complete: boolean;
}

/** Category + Greek kind for an OSM element, or null if it isn't a stop. */
export function classify(t: Record<string, string>): [ResupplyCategory, string] | null {
  switch (t.amenity) {
    case 'drinking_water': return t.drinking_water === 'no' ? null : ['water', 'Βρύση πόσιμου νερού'];
    case 'water_point': return ['water', 'Σημείο νερού'];
    case 'fountain': return t.drinking_water === 'yes' ? ['water', 'Κρήνη με πόσιμο νερό'] : null;
    case 'cafe': return ['cafe', 'Καφέ'];
    case 'pharmacy': return ['firstAid', 'Φαρμακείο'];
    case 'hospital': return ['firstAid', 'Νοσοκομείο'];
    case 'clinic': return ['firstAid', 'Κλινική / Κέντρο υγείας'];
    case 'doctors': return ['firstAid', 'Ιατρείο'];
    case 'bicycle_repair_station': return ['bikeRepair', 'Σταθμός επισκευής ποδηλάτου'];
    case 'compressed_air': return ['bikeRepair', 'Αέρας για λάστιχα'];
    case 'fuel': return ['fuel', 'Βενζινάδικο'];
    case 'restaurant': return ['restaurant', 'Εστιατόριο / Ταβέρνα'];
    case 'fast_food': return ['restaurant', 'Γρήγορο φαγητό'];
    case 'ice_cream': return ['iceCream', 'Παγωτό'];
    case 'toilets': return ['toilets', 'Τουαλέτες'];
    case 'atm': return ['atm', 'ATM'];
    case 'bank': if (t.atm === 'yes') return ['atm', 'Τράπεζα με ATM']; break;
  }
  switch (t.emergency) {
    case 'defibrillator': return ['firstAid', 'Απινιδωτής'];
    case 'ambulance_station': return ['firstAid', 'Σταθμός ΕΚΑΒ'];
    case 'first_aid_kit': return ['firstAid', 'Κουτί πρώτων βοηθειών'];
  }
  switch (t.healthcare) {
    case 'pharmacy': return ['firstAid', 'Φαρμακείο'];
    case 'hospital': return ['firstAid', 'Νοσοκομείο'];
    case 'centre': return ['firstAid', 'Κέντρο υγείας'];
    case 'clinic': return ['firstAid', 'Κλινική / Κέντρο υγείας'];
    case 'doctor': return ['firstAid', 'Ιατρείο'];
  }
  const repairs = t['service:bicycle:repair'] === 'yes';
  switch (t.shop) {
    case 'bicycle': return ['bikeRepair', repairs ? 'Ποδήλατα · επισκευές' : 'Κατάστημα ποδηλάτων'];
    case 'kiosk': return ['kiosk', 'Περίπτερο'];
    case 'supermarket': return ['supermarket', 'Σούπερ μάρκετ'];
    case 'convenience': return ['supermarket', 'Mini market'];
    case 'general': return ['supermarket', 'Παντοπωλείο'];
    case 'bakery': return ['bakery', 'Φούρνος'];
    case 'pastry': return ['bakery', 'Ζαχαροπλαστείο'];
    case 'ice_cream': return ['iceCream', 'Παγωτό'];
  }
  if (repairs) return ['bikeRepair', 'Επισκευή ποδηλάτου'];
  if (t.man_made === 'water_tap' && t.drinking_water === 'yes') return ['water', 'Βρύση'];
  if (t.natural === 'spring' && t.drinking_water === 'yes') return ['water', 'Πηγή (πόσιμη)'];
  switch (t.tourism) {
    case 'hotel': return ['lodging', 'Ξενοδοχείο'];
    case 'guest_house': return ['lodging', 'Ενοικιαζόμενα δωμάτια'];
    case 'hostel': return ['lodging', 'Hostel'];
    case 'motel': return ['lodging', 'Μοτέλ'];
    case 'camp_site': return ['camping', 'Κάμπινγκ'];
  }
  return null;
}

const KIND_EN: Record<string, string> = {
  'Βρύση πόσιμου νερού': 'Drinking fountain', 'Σημείο νερού': 'Water point',
  'Κρήνη με πόσιμο νερό': 'Fountain (drinkable)', 'Καφέ': 'Café', 'Φαρμακείο': 'Pharmacy',
  'Νοσοκομείο': 'Hospital', 'Κλινική / Κέντρο υγείας': 'Clinic / health centre', 'Ιατρείο': 'Doctor',
  'Σταθμός επισκευής ποδηλάτου': 'Bike repair station', 'Αέρας για λάστιχα': 'Tyre air',
  'Βενζινάδικο': 'Fuel station', 'Εστιατόριο / Ταβέρνα': 'Restaurant / taverna',
  'Γρήγορο φαγητό': 'Fast food', 'Παγωτό': 'Ice cream', 'Τουαλέτες': 'Toilets', 'ATM': 'ATM',
  'Τράπεζα με ATM': 'Bank with ATM', 'Απινιδωτής': 'Defibrillator', 'Σταθμός ΕΚΑΒ': 'Ambulance station',
  'Κουτί πρώτων βοηθειών': 'First-aid kit', 'Κέντρο υγείας': 'Health centre',
  'Ποδήλατα · επισκευές': 'Bike shop · repairs', 'Κατάστημα ποδηλάτων': 'Bike shop',
  'Περίπτερο': 'Kiosk', 'Σούπερ μάρκετ': 'Supermarket', 'Mini market': 'Mini market',
  'Παντοπωλείο': 'Grocery', 'Φούρνος': 'Bakery', 'Ζαχαροπλαστείο': 'Pastry shop',
  'Επισκευή ποδηλάτου': 'Bike repair', 'Βρύση': 'Tap', 'Πηγή (πόσιμη)': 'Spring (drinkable)',
  'Ξενοδοχείο': 'Hotel', 'Ενοικιαζόμενα δωμάτια': 'Rooms to let', 'Hostel': 'Hostel',
  'Μοτέλ': 'Motel', 'Κάμπινγκ': 'Camp site',
};
export const kindLabel = (kind: string, locale: string) => (locale === 'el' ? kind : KIND_EN[kind] ?? kind);

/** A stored stop ({id, lat, lng, km, off, tags}) → display stop, or null. */
export function stopFromStored(s: { id: string; lat: number; lng: number; km: number; off: number; tags: Record<string, unknown> }): ResupplyStop | null {
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(s.tags ?? {})) tags[k] = String(v);
  const cls = classify(tags);
  if (!cls) return null;
  const name = ['name', 'name:el', 'brand', 'name:en'].map((k) => tags[k]?.trim()).find((v) => v) ?? null;
  return {
    id: s.id, cat: cls[0], kind: cls[1], name,
    lat: s.lat, lng: s.lng, km: s.km, off: s.off,
    hours: tags.opening_hours,
    phone: tags.phone ?? tags['contact:phone'],
    website: tags.website ?? tags['contact:website'],
  };
}

/** The app's shared-copy key: FNV-1a 32-bit hex of utf8 "brevetId|gpxUrl" (raw route.gpxUrl). */
export function sharedKey(brevetId: string, gpxUrl: string): string {
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(`${brevetId}|${gpxUrl}`)) {
    h = Math.imul(h ^ c, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

// ── Browser-side download (no shared copy yet) ────────────────────────────────

const CORRIDOR_M = 1000;  // stops this far off the route count
const QUERY_TOL_M = 150;  // polyline simplification for Overpass
const SAMPLE_M = 300;     // spacing when covering long segments
const TILE_DEG = 0.02;    // ≈2.2 × 1.8 km query tiles
const CHUNK_KM = 80;
const SAME_VISIT_KM = 3;  // hairpins near one stop = one pass
const SERVERS: [string, number][] = [
  ['https://ovp.dresel.systems/api/interpreter', 45000],
  ['https://overpass-api.de/api/interpreter', 45000],
  ['https://overpass.kumi.systems/api/interpreter', 25000],
];

const FILTERS = [
  'nwr["amenity"~"^(drinking_water|water_point|cafe|pharmacy|hospital|clinic|doctors|bicycle_repair_station|compressed_air|fuel|restaurant|fast_food|ice_cream|toilets|atm)$"]',
  'nwr["amenity"="fountain"]["drinking_water"="yes"]',
  'nwr["amenity"="bank"]["atm"="yes"]',
  'nwr["emergency"~"^(defibrillator|ambulance_station|first_aid_kit)$"]',
  'nwr["healthcare"~"^(pharmacy|hospital|clinic|doctor|centre)$"]',
  'nwr["shop"~"^(bicycle|kiosk|supermarket|convenience|general|bakery|pastry|ice_cream)$"]',
  'nwr["service:bicycle:repair"="yes"]',
  'nwr["man_made"="water_tap"]["drinking_water"="yes"]',
  'nwr["natural"="spring"]["drinking_water"="yes"]',
  'nwr["tourism"~"^(hotel|guest_house|hostel|motel|camp_site)$"]',
];

function overpassQuery(areas: string[], timeoutS = 90): string {
  let q = `[out:json][timeout:${timeoutS}];(`;
  for (const a of areas) for (const f of FILTERS) q += `${f}${a};`;
  return q + ');out center tags;';
}

// Route geometry in a flat metre frame (equirectangular around the mean latitude).
class Route {
  private x: number[] = [];
  private y: number[] = [];
  private cumKm: number[] = [];
  private grid = new Map<number, number[]>();
  private cosLat: number;
  private static R = 6371000;

  constructor(public pts: [number, number][]) {
    this.cosLat = Math.cos((pts.reduce((s, p) => s + p[0], 0) / pts.length) * Math.PI / 180);
    let total = 0;
    pts.forEach(([lat, lng], i) => {
      this.x.push(lng * Math.PI / 180 * Route.R * this.cosLat);
      this.y.push(lat * Math.PI / 180 * Route.R);
      if (i > 0) total += Math.hypot(this.x[i] - this.x[i - 1], this.y[i] - this.y[i - 1]) / 1000;
      this.cumKm.push(total);
    });
    const c = CORRIDOR_M;
    for (let i = 0; i < pts.length - 1; i++) {
      const x0 = Math.floor((Math.min(this.x[i], this.x[i + 1]) - c) / c);
      const x1 = Math.floor((Math.max(this.x[i], this.x[i + 1]) + c) / c);
      const y0 = Math.floor((Math.min(this.y[i], this.y[i + 1]) - c) / c);
      const y1 = Math.floor((Math.max(this.y[i], this.y[i + 1]) + c) / c);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const k = cx * 1000003 + cy;
        const list = this.grid.get(k);
        if (list) list.push(i); else this.grid.set(k, [i]);
      }
    }
  }

  get totalKm() { return this.cumKm[this.cumKm.length - 1]; }

  /** Every pass within the corridor of (lat,lng): [km at the closest point, metres off]. */
  passes(lat: number, lng: number): [number, number][] {
    const px = lng * Math.PI / 180 * Route.R * this.cosLat;
    const py = lat * Math.PI / 180 * Route.R;
    const segs = this.grid.get(Math.floor(px / CORRIDOR_M) * 1000003 + Math.floor(py / CORRIDOR_M));
    if (!segs) return [];
    const hits: [number, number][] = [];
    for (const i of segs) {
      const dx = this.x[i + 1] - this.x[i], dy = this.y[i + 1] - this.y[i];
      const len2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, len2 > 0 ? ((px - this.x[i]) * dx + (py - this.y[i]) * dy) / len2 : 0));
      const d = Math.hypot(px - this.x[i] - t * dx, py - this.y[i] - t * dy);
      if (d <= CORRIDOR_M) hits.push([this.cumKm[i] + t * (this.cumKm[i + 1] - this.cumKm[i]), d]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    let lastKm = -1e9;
    for (const [km, d] of hits) {
      if (km - lastKm > SAME_VISIT_KM) out.push([km, d]);
      else if (d < out[out.length - 1][1]) out[out.length - 1] = [km, d];
      lastKm = km;
    }
    return out;
  }

  /** Indices kept by Douglas–Peucker at tolM metres. */
  simplify(tolM: number): number[] {
    const n = this.pts.length;
    const keep = new Array<boolean>(n).fill(false);
    keep[0] = keep[n - 1] = true;
    const stack: [number, number][] = [[0, n - 1]];
    while (stack.length) {
      const [lo, hi] = stack.pop()!;
      let best = 0, bi = -1;
      const ax = this.x[lo], ay = this.y[lo], dx = this.x[hi] - ax, dy = this.y[hi] - ay;
      const len2 = dx * dx + dy * dy;
      for (let i = lo + 1; i < hi; i++) {
        const t = Math.max(0, Math.min(1, len2 > 0 ? ((this.x[i] - ax) * dx + (this.y[i] - ay) * dy) / len2 : 0));
        const d = Math.hypot(this.x[i] - ax - t * dx, this.y[i] - ay - t * dy);
        if (d > best) { best = d; bi = i; }
      }
      if (best > tolM) { keep[bi] = true; stack.push([lo, bi], [bi, hi]); }
    }
    return keep.flatMap((k, i) => (k ? [i] : []));
  }

  /** The simplified route cut into ~80 km polylines, each starting at the previous one's end. */
  queryChunks(): [number, number][][] {
    const chunks: [number, number][][] = [];
    let cur: [number, number][] = [];
    let startKm = 0;
    for (const i of this.simplify(QUERY_TOL_M)) {
      cur.push(this.pts[i]);
      if (this.cumKm[i] - startKm >= CHUNK_KM) {
        chunks.push(cur);
        cur = [cur[cur.length - 1]];
        startKm = this.cumKm[i];
      }
    }
    if (cur.length > 1 || chunks.length === 0) chunks.push(cur);
    return chunks;
  }
}

// Grid tiles touched by a chunk's corridor ("cy,cx" strings).
function cells(chunk: [number, number][]): Set<string> {
  const padLat = (CORRIDOR_M + QUERY_TOL_M + SAMPLE_M) / 111320;
  const cosLat = Math.cos(chunk[0][0] * Math.PI / 180);
  const padLng = padLat / cosLat;
  const out = new Set<string>();
  const cover = (lat: number, lng: number) => {
    for (let cy = Math.floor((lat - padLat) / TILE_DEG); cy <= Math.floor((lat + padLat) / TILE_DEG); cy++)
      for (let cx = Math.floor((lng - padLng) / TILE_DEG); cx <= Math.floor((lng + padLng) / TILE_DEG); cx++)
        out.add(`${cy},${cx}`);
  };
  for (let i = 0; i < chunk.length; i++) {
    cover(chunk[i][0], chunk[i][1]);
    if (i === chunk.length - 1) break;
    const [lat0, lng0] = chunk[i], [lat1, lng1] = chunk[i + 1];
    const lenM = Math.hypot((lat1 - lat0) * 111320, (lng1 - lng0) * 111320 * cosLat);
    const n = Math.ceil(lenM / SAMPLE_M);
    for (let k = 1; k < n; k++) cover(lat0 + (lat1 - lat0) * k / n, lng0 + (lng1 - lng0) * k / n);
  }
  return out;
}

// Tiles merged into rectangles: row runs, then identical runs stacked.
function boxes(cellSet: Set<string>): string[] {
  const list = [...cellSet].map((s) => s.split(',').map(Number) as [number, number])
    .sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const runs = new Map<number, [number, number][]>();
  for (const [cy, cx] of list) {
    const r = runs.get(cy) ?? [];
    if (r.length && r[r.length - 1][1] === cx - 1) r[r.length - 1] = [r[r.length - 1][0], cx];
    else r.push([cx, cx]);
    runs.set(cy, r);
  }
  const rects: number[][] = []; // [cy0, cy1, cx0, cx1]
  let active = new Map<string, number[]>();
  for (const cy of [...runs.keys()].sort((a, b) => a - b)) {
    const next = new Map<string, number[]>();
    for (const run of runs.get(cy)!) {
      const key = `${run[0]},${run[1]}`;
      let r = active.get(key);
      if (r && r[1] === cy - 1) r[1] = cy;
      else { r = [cy, cy, run[0], run[1]]; rects.push(r); }
      next.set(key, r);
    }
    active = next;
  }
  const f = (v: number) => (v * TILE_DEG).toFixed(4);
  return rects.map((r) => `(${f(r[0])},${f(r[2])},${f(r[1] + 1)},${f(r[3] + 1)})`);
}

async function overpass(q: string, preferred: string | null): Promise<{ body: { elements?: unknown[] }; server: string }> {
  const order = [...SERVERS].sort((a, b) => (a[0] === preferred ? -1 : b[0] === preferred ? 1 : 0));
  let last: unknown = null;
  for (const [server, ms] of order) {
    try {
      const res = await fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: q }),
        signal: AbortSignal.timeout(ms),
      });
      if (res.ok) return { body: await res.json(), server };
      last = `HTTP ${res.status}`;
    } catch (e) { last = e; }
  }
  throw new Error(`Overpass: ${String(last)}`);
}

async function loadTrack(gpxUrl: string): Promise<[number, number][]> {
  const text = await (await fetch(gpxUrl)).text();
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const pts: [number, number][] = [];
  doc.querySelectorAll('trkpt, rtept').forEach((p) => {
    const lat = parseFloat(p.getAttribute('lat') ?? ''), lng = parseFloat(p.getAttribute('lon') ?? '');
    if (isFinite(lat) && isFinite(lng)) pts.push([lat, lng]);
  });
  return pts;
}

/**
 * Downloads the stops along the route from Overpass, chunk by chunk (only the
 * tiles each chunk adds), reporting [done, total]. Chunks that fail are skipped;
 * the result says whether every chunk arrived.
 */
export async function downloadResupply(
  gpxUrl: string,
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ResupplyData> {
  const pts = await loadTrack(gpxUrl);
  if (pts.length < 2) throw new Error('GPX');
  const route = new Route(pts);
  const chunks = route.queryChunks();
  const covered = new Set<string>();
  const own = chunks.map((ch) => {
    const c = [...cells(ch)].filter((k) => !covered.has(k));
    c.forEach((k) => covered.add(k));
    return new Set(c);
  });
  const stops: ResupplyStop[] = [];
  const seen = new Set<string>();
  let done = 0, failed = 0, preferred: string | null = null;
  const total = chunks.length;
  onProgress(0, total);
  for (let c = 0; c < total; c++) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (own[c].size === 0) { done++; onProgress(done, total); continue; }
    // Two chunks with no server answering: they're down, not busy.
    if (done === 0 && failed >= 2) break;
    try {
      const { body, server } = await overpass(overpassQuery(boxes(own[c])), preferred);
      preferred = server;
      for (const e of (body.elements ?? []) as { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[]) {
        const id = `${e.type}/${e.id}`;
        if (seen.has(id)) continue;
        const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
        if (lat == null || lng == null) continue;
        const tags = e.tags ?? {};
        if (!classify(tags)) continue;
        seen.add(id);
        for (const [km, off] of route.passes(lat, lng)) {
          const s = stopFromStored({ id, lat, lng, km: Math.round(km * 100) / 100, off: Math.round(off), tags });
          if (s) stops.push(s);
        }
      }
      done++;
    } catch {
      failed++;
    }
    onProgress(done, total);
  }
  if (done === 0) throw new Error('Overpass');
  stops.sort((a, b) => a.km - b.km);
  return { stops, totalKm: route.totalKm, fetchedAt: Date.now(), source: 'live', complete: done === total };
}
