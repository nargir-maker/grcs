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

  const { q, mode } = await req.json();
  const term = (q ?? '').toString().trim();
  const searchMode = ['name', 'lepote', 'har', 'private'].includes(mode) ? mode : 'name';

  const base = adminDb.collection('members');
  let snap: FirebaseFirestore.QuerySnapshot;

  try {
    // Everyone who set their profile to private (app or site). Single-field
    // filter, so no composite index; sorted and narrowed by surname here.
    if (searchMode === 'private') {
      snap = await base.where('profile_type', '==', 'private')
        .select('name_el', 'surname_el', 'reg_lepote.id', 'reg_har.id', 'account_type', 'profile_type', 'deleted')
        .limit(1000).get();
    } else if (term && searchMode === 'lepote') {
      const idNum = parseInt(term);
      snap = !isNaN(idNum)
        ? await base.where('reg_lepote.id', '==', idNum).limit(20).get()
        : await base.where('reg_lepote.id', '==', term).limit(20).get();
      if (snap.empty && !isNaN(idNum)) {
        snap = await base.where('reg_lepote.id', '==', term).limit(20).get();
      }
    } else if (term && searchMode === 'har') {
      const idNum = parseInt(term);
      snap = !isNaN(idNum)
        ? await base.where('reg_har.id', '==', idNum).limit(20).get()
        : await base.where('reg_har.id', '==', term).limit(20).get();
      if (snap.empty && !isNaN(idNum)) {
        snap = await base.where('reg_har.id', '==', term).limit(20).get();
      }
    } else if (term) {
      const cap = term.charAt(0).toUpperCase() + term.slice(1);
      snap = await base
        .where('surname_el', '>=', cap)
        .where('surname_el', '<=', cap + '')
        .orderBy('surname_el')
        .limit(20)
        .get();
    } else {
      snap = await base.orderBy('surname_el').limit(20).get();
    }

    let results = snap.docs.map(d => {
      const raw = d.data();
      const lepote = raw.reg_lepote ?? {};
      const har = raw.reg_har ?? {};
      return {
        id: d.id,
        firstName: raw.name_el ?? '',
        lastName: raw.surname_el ?? '',
        lepoteId: lepote.id?.toString() ?? '',
        harId: har.id?.toString() ?? '',
        accountType: raw.account_type?.toString() ?? 'user',
        profileType: raw.profile_type?.toString() ?? 'private',
        deleted: raw.deleted === true,
      };
    });

    if (searchMode === 'private') {
      const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const q = fold(term);
      results = results
        .filter(r => !r.deleted && (!q || fold(`${r.lastName} ${r.firstName}`).includes(q)))
        .sort((a, b) => a.lastName.localeCompare(b.lastName, 'el') || a.firstName.localeCompare(b.firstName, 'el'));
      return NextResponse.json({ results, total: results.length, capped: snap.size >= 1000 });
    }

    return NextResponse.json({ results });
  } catch (e) {
    console.error('Admin member search error:', e);
    return NextResponse.json({ error: 'Search failed' }, { status: 500 });
  }
}
