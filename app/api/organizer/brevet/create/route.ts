import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/app/lib/firebaseAdmin';

function hoursToHHMM(h: number): string {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export async function POST(req: NextRequest) {
  if (!adminDb) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }

  const session = await getServerSession();
  const sessionUser = session?.user as any;
  if (!sessionUser?.isOrganizer || !sessionUser.organizerClubId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const organizerId = sessionUser.organizerClubId as string;

  const body = await req.json();

  const title = (body.title ?? '').trim();
  const date = body.date ?? '';
  const startTime = body.startTime ?? '07:00';
  const dist = body.distancePreset === 'other'
    ? parseFloat(body.distanceCustom) || 0
    : Number(body.distancePreset) || 0;

  if (!title || !date || !dist) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  const year = new Date(date).getFullYear();
  const citySlug = (body.start || 'unknown').toString().toLowerCase()
    .replace(/\s+/g, '-').replace(/[^\w-]/g, '').slice(0, 20);
  const docId = `${year}_${citySlug}_${dist}_${organizerId}`;
  const dateIso = `${date}T${startTime}:00+02:00`;
  const durationHours = parseFloat(body.durationHours) || 0;
  const durHHMM = hoursToHHMM(durationHours);

  const start = new Date(`${date}T${startTime}`);
  const endDt = isNaN(start.getTime()) ? null : new Date(start.getTime() + durationHours * 3_600_000);

  const docRef = adminDb.collection('all_brevets').doc(docId);
  const existing = await docRef.get();
  if (existing.exists) {
    return NextResponse.json({ error: 'Brevet already exists' }, { status: 409 });
  }

  await docRef.set({
    info: {
      title,
      date: dateIso,
      distance: dist,
      type: body.type ?? 'BRM',
      certification: body.certification ?? 'A.C.P.',
      organizerId,
      coOrganizerId: body.coOrganizerId ?? '',
      active: !!body.active,
      registrationOpen: !!body.registrationOpen,
    },
    route: {
      start: body.start ?? '',
      startCoords: body.startCoords ?? '',
      finish: body.finish ?? '',
      finishCoords: body.finishCoords ?? '',
      viaCities: body.viaCities ?? '',
      ascent: parseInt(body.ascent) || 0,
      descent: parseInt(body.descent) || 0,
      wcs: parseFloat(body.wcs) || 0,
      climbCount: 0,
      climbSeverity: 0,
      duration: durHHMM,
      gpxUrl: body.gpxUrl ?? '',
      mapUrl: body.mapUrl ?? '',
    },
    extra: {
      description: (body.description ?? '').trim(),
      hasMedal: !!body.hasMedal,
      medalCost: body.hasMedal ? (parseFloat(body.medalCost) || 0) : 0,
      entryCost: parseFloat(body.entryCost) || 0,
      flecheData: body.flecheData ?? '',
      registration: (body.externalRegistration ?? '').trim(),
      imageUrl: '',
      closeTimeIso: endDt?.toISOString() ?? '',
      allowPreRide: !!body.allowPreRide,
      allowPostRide: !!body.allowPostRide,
      allowCustomStart: !!body.allowCustomStart,
    },
    controls: Array.isArray(body.controls) ? body.controls : [],
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ ok: true, id: docId });
}
