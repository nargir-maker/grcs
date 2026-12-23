import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { isSupporter, isTester } from '@/app/lib/memberRole';

// Full member registry for /members/directory: every non-deleted member,
// regardless of profile_type, for any signed-in user. Mirrors the mobile
// app's MembersDirectoryPage, which filters and searches its local member
// list. Here the server sends the list once (only the fields the directory
// shows) and the page filters it in the browser.

export interface DirectoryMember {
  id: string;
  fn: string;   // name_el
  ln: string;   // surname_el
  fnEn: string; // name_en
  lnEn: string; // surname_en
  father: string;
  g: '' | 'M' | 'F';
  lep: string;  // reg_lepote.id
  har: string;  // reg_har.id
  lepNo: string; // info.reg_lepote_id (display)
  harNo: string; // info.reg_har_id (display)
  ins: boolean; // reg_lepote.insurance non-empty
  sup?: true;   // account_type contains 'supporter' (app: isSupporter)
  tst?: true;   // account_type contains 'tester' (app: isTester)
}

// Per server instance; a few hundred reads at most every TTL.
const TTL_MS = 10 * 60 * 1000;
let cache: { at: number; members: DirectoryMember[] } | null = null;
let inflight: Promise<DirectoryMember[]> | null = null;

const str = (v: unknown) => (v == null ? '' : String(v).trim());

async function loadMembers(): Promise<DirectoryMember[]> {
  const snap = await adminDb!
    .collection('members')
    .select(
      'name_el', 'surname_el', 'name_en', 'surname_en', 'father_name_el', 'gender',
      'reg_lepote.id', 'reg_lepote.insurance', 'reg_har.id',
      'info.reg_lepote_id', 'info.reg_har_id', 'deleted', 'account_type',
    )
    .get();
  const out: DirectoryMember[] = [];
  for (const d of snap.docs) {
    const r = d.data();
    if (r.deleted === true) continue;
    const lep = str(r.reg_lepote?.id);
    const har = str(r.reg_har?.id);
    const g = str(r.gender);
    out.push({
      id: d.id,
      fn: str(r.name_el),
      ln: str(r.surname_el),
      fnEn: str(r.name_en),
      lnEn: str(r.surname_en),
      father: str(r.father_name_el),
      g: g === 'M' || g === 'F' ? g : '',
      lep: lep === '0' ? '' : lep,
      har: har === '0' ? '' : har,
      lepNo: str(r.info?.reg_lepote_id),
      harNo: str(r.info?.reg_har_id),
      ins: str(r.reg_lepote?.insurance) !== '',
      ...(isSupporter(str(r.account_type)) ? { sup: true as const } : {}),
      ...(isTester(str(r.account_type)) ? { tst: true as const } : {}),
    });
  }
  return out;
}

export async function GET() {
  const session = await getServerSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!adminDb) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }

  try {
    if (!cache || Date.now() - cache.at > TTL_MS) {
      inflight ??= loadMembers().finally(() => { inflight = null; });
      cache = { at: Date.now(), members: await inflight };
    }
    return NextResponse.json(
      { members: cache.members },
      { headers: { 'Cache-Control': 'private, max-age=300' } },
    );
  } catch (e) {
    console.error('Member directory load error:', e);
    return NextResponse.json({ error: 'Load failed' }, { status: 500 });
  }
}
