import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';

export async function POST(req: NextRequest) {
  if (!adminDb) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }

  const session = await getServerSession();
  const sessionUser = session?.user as any;
  if (!sessionUser?.isOrganizer || !sessionUser.organizerAccountId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { fullName, phone } = await req.json();
  if (!fullName || typeof fullName !== 'string' || !phone || typeof phone !== 'string') {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  }

  await adminDb.collection('organizer_accounts').doc(sessionUser.organizerAccountId).update({
    fullName: fullName.trim(),
    phone: phone.trim(),
    updatedAt: new Date(),
  });

  return NextResponse.json({ ok: true });
}
