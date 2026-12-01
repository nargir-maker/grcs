import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { isAdmin } from '@/app/lib/adminAuth';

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
  if (!sessionUser?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json();
  const { id, ...fields } = body;
  if (!id || typeof id !== 'string') {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }

  const docRef = adminDb.collection('all_brevets').doc(id);
  const existing = await docRef.get();
  if (!existing.exists) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const existingOrganizerId = existing.data()?.info?.organizerId ?? '';

  const callerIsAdmin = await isAdmin(sessionUser.email);
  const callerIsOwningOrganizer = !!sessionUser.isOrganizer && sessionUser.organizerClubId === existingOrganizerId;
  if (!callerIsAdmin && !callerIsOwningOrganizer) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const title = (fields.title ?? '').trim();
  const date = fields.date ?? '';
  const startTime = fields.startTime ?? '07:00';
  const dist = fields.distancePreset === 'other'
    ? parseFloat(fields.distanceCustom) || 0
    : Number(fields.distancePreset) || 0;

  if (!title || !date || !dist) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  const dateIso = `${date}T${startTime}:00+02:00`;
  const durationHours = parseFloat(fields.durationHours) || 0;
  const durHHMM = hoursToHHMM(durationHours);

  const start = new Date(`${date}T${startTime}`);
  const endDt = isNaN(start.getTime()) ? null : new Date(start.getTime() + durationHours * 3_600_000);

  // Only admin may reassign which club organizes this brevet
  const organizerId = callerIsAdmin && typeof fields.organizerId === 'string' && fields.organizerId
    ? fields.organizerId
    : existingOrganizerId;

  await docRef.update({
    info: {
      title,
      date: dateIso,
      distance: dist,
      type: fields.type ?? 'BRM',
      certification: fields.certification ?? 'A.C.P.',
      organizerId,
      coOrganizerId: fields.coOrganizerId ?? '',
      active: !!fields.active,
      registrationOpen: !!fields.registrationOpen,
    },
    route: {
      start: fields.start ?? '',
      startCoords: fields.startCoords ?? '',
      finish: fields.finish ?? '',
      finishCoords: fields.finishCoords ?? '',
      viaCities: fields.viaCities ?? '',
      ascent: parseInt(fields.ascent) || 0,
      descent: parseInt(fields.descent) || 0,
      wcs: parseFloat(fields.wcs) || 0,
      climbCount: 0,
      climbSeverity: 0,
      duration: durHHMM,
      gpxUrl: fields.gpxUrl ?? '',
      mapUrl: fields.mapUrl ?? '',
    },
    extra: {
      description: (fields.description ?? '').trim(),
      hasMedal: !!fields.hasMedal,
      medalCost: fields.hasMedal ? (parseFloat(fields.medalCost) || 0) : 0,
      entryCost: parseFloat(fields.entryCost) || 0,
      flecheData: fields.flecheData ?? '',
      registration: (fields.externalRegistration ?? '').trim(),
      imageUrl: '',
      closeTimeIso: endDt?.toISOString() ?? '',
      allowPreRide: !!fields.allowPreRide,
      allowPostRide: !!fields.allowPostRide,
      allowCustomStart: !!fields.allowCustomStart,
    },
    controls: Array.isArray(fields.controls) ? fields.controls : [],
    updatedAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ ok: true });
}
