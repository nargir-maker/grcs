import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { sharedKey, stopFromStored, type ResupplyData, type ResupplyStop } from '@/app/lib/resupply';

// The app's shared resupply copy for a brevet (route_resupply/{key} + parts),
// read-only. Its rules need Firebase Auth, which the site doesn't use, so it is
// read here with the admin SDK. Only OSM points (public data) leave the server.
// 404 = no usable copy yet → the page can download from Overpass itself.

const MAX_AGE_MS = 90 * 24 * 3600 * 1000; // same as the app: older copies are refreshed

type StoredStop = { id: string; lat: number; lng: number; km: number; off: number; tags: Record<string, unknown> };

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id || id.includes('/')) return NextResponse.json({ error: 'Bad id' }, { status: 400 });
  if (!adminDb) return NextResponse.json({ error: 'Server not configured' }, { status: 503 });

  try {
    const brevet = await adminDb.collection('all_brevets').doc(id).get();
    // The app keys the copy on the raw route.gpxUrl, not the normalised one.
    const gpxUrl = brevet.get('route.gpxUrl')?.toString() ?? '';
    if (!brevet.exists || !gpxUrl) return NextResponse.json({ missing: true }, { status: 404 });

    const ref = adminDb.collection('route_resupply').doc(sharedKey(id, gpxUrl));
    const m = (await ref.get()).data();
    const gen = Number(m?.gen);
    if (!m || m.v !== 1 || !gen || Date.now() - gen > MAX_AGE_MS) {
      return NextResponse.json({ missing: true }, { status: 404 });
    }

    const parts = await Promise.all(
      Array.from({ length: Number(m.parts) || 0 }, (_, i) => ref.collection('parts').doc(String(i)).get()),
    );
    const stops: ResupplyStop[] = [];
    for (const p of parts) {
      // Parts carry the main doc's gen, so two uploads are never mixed.
      if (Number(p.get('gen')) !== gen) return NextResponse.json({ missing: true }, { status: 404 });
      for (const s of JSON.parse(p.get('stops') ?? '[]') as StoredStop[]) {
        const stop = stopFromStored(s);
        if (stop) stops.push(stop);
      }
    }
    stops.sort((a, b) => a.km - b.km);

    const body: ResupplyData = {
      stops, totalKm: Number(m.totalKm) || 0, fetchedAt: gen, source: 'shared', complete: true,
    };
    return NextResponse.json(body, {
      headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' },
    });
  } catch (e) {
    console.error('brevet-resupply error:', e);
    return NextResponse.json({ error: 'Read failed' }, { status: 500 });
  }
}
