import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { isAdmin } from '@/app/lib/adminAuth';

const STATUSES = ['pending_admin_approval', 'approved', 'rejected'] as const;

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

  const body = await req.json().catch(() => ({}));
  const status = body.status === 'all' || STATUSES.includes(body.status)
    ? body.status
    : 'pending_admin_approval';

  try {
    const snap = status === 'all'
      ? await adminDb.collection('organizer_accounts').orderBy('createdAt', 'desc').get()
      : await adminDb.collection('organizer_accounts').where('status', '==', status).orderBy('createdAt', 'desc').get();

    const clubCache = new Map<string, string>();
    const applications = await Promise.all(snap.docs.map(async d => {
      const data = d.data();
      let clubName = clubCache.get(data.clubId);
      if (clubName === undefined) {
        const clubSnap = await adminDb!.collection('clubs').doc(data.clubId).get();
        clubName = clubSnap.data()?.CLUB_NAME_SHORT_GR ?? data.clubId;
        clubCache.set(data.clubId, clubName!);
      }
      return {
        id: d.id,
        email: data.email,
        fullName: data.fullName,
        phone: data.phone,
        clubId: data.clubId,
        clubName,
        status: data.status,
        createdAt: data.createdAt?.toDate?.()?.toISOString() ?? null,
      };
    }));

    return NextResponse.json({ applications });
  } catch (e) {
    console.error('Organizer applications list error:', e);
    return NextResponse.json({ error: 'List failed' }, { status: 500 });
  }
}
