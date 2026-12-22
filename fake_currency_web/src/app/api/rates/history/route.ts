import { NextRequest, NextResponse } from 'next/server';
import { getHistory } from '@/lib/rates/rates';

/** GET /api/rates/history?days=7|30 : PKR per unit for each day, oldest first. */
export async function GET(req: NextRequest) {
  const days = Number(req.nextUrl.searchParams.get('days') ?? '7');
  try {
    const points = await getHistory(Number.isFinite(days) ? days : 7);
    return NextResponse.json(
      { base: 'PKR', days: points.length, points },
      { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } },
    );
  } catch (e) {
    return NextResponse.json({ error: `History is unavailable right now. ${String(e)}` }, { status: 503 });
  }
}
