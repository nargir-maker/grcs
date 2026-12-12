import { NextResponse } from 'next/server';
import { getCachedStats } from '@/app/lib/memberStatsCache';

// Slim ranking order for the profile page: only [lepoteId, harId] per member,
// in rank order. The profile just needs "my position of N", so it doesn't
// download the full ~3.4 MB /api/pantheon payload.
export const dynamic = 'force-static';
export const revalidate = 86400;

type Ranked = { lepoteId: string; harId: string };
const ids = (arr: Ranked[]): [string, string][] => arr.map(m => [m.lepoteId, m.harId]);

export async function GET() {
  try {
    const { pantheon } = await getCachedStats();
    const club = (c: 'ACP' | 'HAR') => ({
      km: ids(pantheon.byClub[c].kmRanking),
      ascent: ids(pantheon.byClub[c].ascentRanking),
      brevets: ids(pantheon.byClub[c].brevetsRanking),
    });
    return NextResponse.json({
      km: ids(pantheon.kmRanking),
      ascent: ids(pantheon.ascentRanking),
      brevets: ids(pantheon.brevetsRanking),
      fdc: ids(pantheon.fdcRanking),
      byClub: { ACP: club('ACP'), HAR: club('HAR') },
    });
  } catch {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }
}
