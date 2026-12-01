import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { hashPassword, verifyPassword, isPasswordStrongEnough } from '@/app/lib/passwords';

export async function POST(req: NextRequest) {
  if (!adminDb) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }

  const session = await getServerSession();
  const sessionUser = session?.user as any;
  if (!sessionUser?.isOrganizer || !sessionUser.organizerAccountId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { currentPassword, newPassword } = await req.json();
  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  }
  if (!isPasswordStrongEnough(newPassword)) {
    return NextResponse.json({ error: 'Weak password' }, { status: 400 });
  }

  const accountRef = adminDb.collection('organizer_accounts').doc(sessionUser.organizerAccountId);
  const accountSnap = await accountRef.get();
  if (!accountSnap.exists) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  const data = accountSnap.data()!;
  if (!(await verifyPassword(currentPassword, data.passwordHash))) {
    return NextResponse.json({ error: 'Wrong current password' }, { status: 403 });
  }

  const passwordHash = await hashPassword(newPassword);
  await accountRef.update({ passwordHash, updatedAt: new Date() });

  return NextResponse.json({ ok: true });
}
