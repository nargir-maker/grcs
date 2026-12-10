// app/lib/brevetServer.ts
// Server-side read of one brevet for link previews (generateMetadata and the
// opengraph-image route). Uses the Firestore REST API with the public web key:
// `all_brevets` and `clubs` are world-readable, so no Admin credentials are
// needed and it works the same locally and on Vercel. Answers are cached for an
// hour, so a burst of link scrapes costs one Firestore read.

const PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const API_KEY    = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

type RestValue = {
  stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean;
  nullValue?: null; timestampValue?: string;
  mapValue?: { fields?: Record<string, RestValue> };
  arrayValue?: { values?: RestValue[] };
};

function plain(v: RestValue | undefined): unknown {
  if (!v) return undefined;
  if (v.stringValue !== undefined)    return v.stringValue;
  if (v.integerValue !== undefined)   return Number(v.integerValue);
  if (v.doubleValue !== undefined)    return v.doubleValue;
  if (v.booleanValue !== undefined)   return v.booleanValue;
  if (v.timestampValue !== undefined) return v.timestampValue;
  if (v.mapValue) return plainMap(v.mapValue.fields);
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(plain);
  return null;
}
function plainMap(fields: Record<string, RestValue> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields ?? {})) out[k] = plain(v);
  return out;
}

async function getDocument(path: string): Promise<Record<string, unknown> | null> {
  if (!PROJECT_ID || !API_KEY) return null;
  const url = `${BASE}/${path.split('/').map(encodeURIComponent).join('/')}?key=${API_KEY}`;
  try {
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    const json = await res.json() as { fields?: Record<string, RestValue> };
    return plainMap(json.fields);
  } catch {
    return null;
  }
}

export interface BrevetMeta {
  id: string;
  title: string;
  distance: number;
  type: string;
  date: Date | null;
  start: string;
  certification: string;
  ascent: number;
  organizer: string;
  imageUrl: string;
}

const str = (v: unknown) => (v ?? '').toString().trim();

export async function fetchBrevetMeta(id: string): Promise<BrevetMeta | null> {
  const d = await getDocument(`all_brevets/${id}`);
  if (!d) return null;
  const info  = (d.info  ?? {}) as Record<string, unknown>;
  const route = (d.route ?? {}) as Record<string, unknown>;
  const extra = (d.extra ?? {}) as Record<string, unknown>;

  const rawDate = str(info.date);
  const parsed  = rawDate ? new Date(rawDate) : null;
  const organizerId = str(info.organizerId);
  let organizer = '';
  if (organizerId) {
    const club = await getDocument(`clubs/${organizerId}`);
    organizer = str(club?.CLUB_NAME_SHORT_GR) || str(club?.CLUB_NAME_SHORT_EN);
  }
  return {
    id,
    title: str(info.title) || id,
    distance: parseInt(str(info.distance)) || 0,
    type: str(info.type) || 'BRM',
    date: parsed && !isNaN(parsed.getTime()) ? parsed : null,
    start: str(route.start),
    certification: str(info.certification),
    ascent: parseInt(str(route.ascent)) || 0,
    organizer,
    imageUrl: str(extra.imageUrl),
  };
}

/** "Σάβ 16 Μαΐ 2026 · 06:00" in Greek time, whatever the server's zone. */
export function formatBrevetDate(d: Date, locale: string): string {
  const loc = locale === 'el' ? 'el-GR' : 'en-GB';
  const day = new Intl.DateTimeFormat(loc, {
    timeZone: 'Europe/Athens', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
  return `${day} · ${time}`;
}
