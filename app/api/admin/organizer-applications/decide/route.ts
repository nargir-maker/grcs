import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { isAdmin } from '@/app/lib/adminAuth';
import { sendMail, buildApprovalResultEmail } from '@/app/lib/mailer';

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

  const { id, decision, rejectionReason } = await req.json();
  if (!id || !['approve', 'reject'].includes(decision)) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  try {
    const docRef = adminDb.collection('organizer_accounts').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    const data = snap.data()!;
    if (data.status !== 'pending_admin_approval') {
      return NextResponse.json({ error: 'Already decided' }, { status: 409 });
    }

    const approved = decision === 'approve';
    await docRef.update({
      status: approved ? 'approved' : 'rejected',
      adminDecisionBy: session.user.email,
      adminDecisionAt: new Date(),
      rejectionReason: approved ? null : ((rejectionReason ?? '').toString().trim() || null),
      updatedAt: new Date(),
    });

    const { subject, html } = buildApprovalResultEmail(approved, 'el', approved ? undefined : rejectionReason);
    sendMail({ to: data.email, subject, html }).catch(e => console.error('Decision email failed:', e));

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Organizer application decide error:', e);
    return NextResponse.json({ error: 'Decision failed' }, { status: 500 });
  }
}
