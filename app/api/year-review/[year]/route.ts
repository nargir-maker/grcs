import { NextResponse } from 'next/server';
import { getCachedStats } from '@/app/lib/memberStatsCache';
import { adminDb } from '@/app/lib/firebaseAdmin';

// «Η χρονιά σε αριθμούς» for the holiday card on the home page: a few totals
// for one year (~200 bytes). Rendered on first request, then cached a day.
export const revalidate = 86400;

export function generateStaticParams() {
  return [];
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  try {
    const { year } = await params;
    const { pantheon, community } = await getCachedStats();
    const y = pantheon.byYearClub[year];
    if (!y) return NextResponse.json({ year, review: null });
    return NextResponse.json({ year, review: { ...summary(y, community, year), events: await countEvents(year) } });
  } catch {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }
}

// Brevets held that year, from the calendar. Not from member histories: those
// also hold permanents and solo repeats on other days, which would inflate it.
// An aggregation query costs one read per 1000 docs.
async function countEvents(year: string): Promise<number | null> {
  try {
    const snap = await adminDb!.collection('all_brevets')
      .where('info.date', '>=', `${year}-01-01`).where('info.date', '<', `${Number(year) + 1}-01-01`)
      .count().get();
    return snap.data().count;
  } catch {
    return null;
  }
}

type Stats = Awaited<ReturnType<typeof getCachedStats>>;
function summary(y: Stats['pantheon']['byYearClub'][string], community: Stats['community'], year: string) {
  return {
    riders: y.totalRiders,
    newRiders: (community.newWomenByYear[year] ?? 0) + (community.newMenByYear[year] ?? 0),
    km: y.totalKm,
    finishes: y.totalBrevets, // rider finishes, one per rider per brevet
    ascent: Math.round(y.ALL.ascentRanking.reduce((s, m) => s + m.totalAscent, 0)),
    srRiders: y.ALL.srRanking.length,
  };
}
