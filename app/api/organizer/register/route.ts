import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { hashPassword, isPasswordStrongEnough } from '@/app/lib/passwords';

export async function POST(req: NextRequest) {
  if (!adminDb) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }

  const body = await req.json();
  const fullName = (body.fullName ?? '').toString().trim();
  const phone = (body.phone ?? '').toString().trim();
  const clubId = (body.clubId ?? '').toString().trim();
  const password = (body.password ?? '').toString();
  const email = (body.email ?? '').toString().trim().toLowerCase();

  if (!fullName || !phone || !clubId || !email) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return NextResponse.json({ error: 'Invalid email' }, { status: 400 });
  }
  if (!isPasswordStrongEnough(password)) {
    return NextResponse.json({ error: 'Weak password' }, { status: 400 });
  }

  const clubSnap = await adminDb.collection('clubs').doc(clubId).get();
  if (!clubSnap.exists) {
    return NextResponse.json({ error: 'Invalid club' }, { status: 400 });
  }

  try {
    const existingSnap = await adminDb
      .collection('organizer_accounts')
      .where('email', '==', email)
      .get();
    const hasActiveApplication = existingSnap.docs.some(d => d.data().status !== 'rejected');
    if (hasActiveApplication) {
      return NextResponse.json({ error: 'Already applied' }, { status: 409 });
    }

    const passwordHash = await hashPassword(password);
    const now = new Date();

    await adminDb.collection('organizer_accounts').add({
      email,
      passwordHash,
      fullName,
      phone,
      clubId,
      status: 'pending_admin_approval',
      adminDecisionBy: null,
      adminDecisionAt: null,
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Organizer register error:', e);
    return NextResponse.json({ error: 'Registration failed' }, { status: 500 });
  }
}
