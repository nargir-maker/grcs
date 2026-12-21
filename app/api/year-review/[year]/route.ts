import { NextResponse } from 'next/server';
import { getCachedStats } from '@/app/lib/memberStatsCache';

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
    return NextResponse.json({
      year,
      review: {
        riders: y.totalRiders,
        newRiders: (community.newWomenByYear[year] ?? 0) + (community.newMenByYear[year] ?? 0),
        km: y.totalKm,
        brevets: y.totalBrevets,
        ascent: Math.round(y.ALL.ascentRanking.reduce((s, m) => s + m.totalAscent, 0)),
        srRiders: y.ALL.srRanking.length,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Server not configured' }, { status: 503 });
  }
}
