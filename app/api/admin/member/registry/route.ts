// Admin — registry numbers (ΛΕ.ΠΟ.Τ.Ε. / H.A.R.), profile privacy and role for a list of member ids,
// for the «Δραστηριότητα Web» list on /admin. Read-only; private profiles too,
// which the browser cannot read itself.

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

  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids)
    ? [...new Set(body.ids.map((x: unknown) => (x ?? '').toString().trim()).filter((x: string) => x && !x.includes('/')))].slice(0, 100) as string[]
    : [];
  if (!ids.length) return NextResponse.json({ registry: {} });

  try {
    const snaps = await adminDb.getAll(...ids.map(id => adminDb!.collection('members').doc(id)));
    const registry: Record<string, { lepoteId: string; harId: string; profileType: string; accountType: string }> = {};
    for (const s of snaps) {
      if (!s.exists) continue;
      const raw = s.data() ?? {};
      registry[s.id] = {
        lepoteId: raw.reg_lepote?.id?.toString() ?? '',
        harId: raw.reg_har?.id?.toString() ?? '',
        profileType: raw.profile_type?.toString() ?? 'private',
        accountType: raw.account_type?.toString() ?? 'user',
      };
    }
    return NextResponse.json({ registry });
  } catch (e) {
    console.error('Admin registry lookup error:', e);
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
  }
}
