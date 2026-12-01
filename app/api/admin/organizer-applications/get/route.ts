import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { isAdmin } from '@/app/lib/adminAuth';

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!adminDb) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }
  if (!(await isAdmin(session.user.email))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await req.json();
  if (!id) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const snap = await adminDb.collection('organizer_accounts').doc(id).get();
  if (!snap.exists) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const data = snap.data()!;
  const clubSnap = await adminDb.collection('clubs').doc(data.clubId).get();

  return NextResponse.json({
    application: {
      id: snap.id,
      email: data.email,
      fullName: data.fullName,
      phone: data.phone,
      clubId: data.clubId,
      clubName: clubSnap.data()?.CLUB_NAME_SHORT_GR ?? data.clubId,
      status: data.status,
      adminDecisionBy: data.adminDecisionBy ?? null,
      adminDecisionAt: data.adminDecisionAt?.toDate?.()?.toISOString() ?? null,
      rejectionReason: data.rejectionReason ?? null,
      createdAt: data.createdAt?.toDate?.()?.toISOString() ?? null,
      lastLoginAt: data.lastLoginAt?.toDate?.()?.toISOString() ?? null,
    },
  });
}
