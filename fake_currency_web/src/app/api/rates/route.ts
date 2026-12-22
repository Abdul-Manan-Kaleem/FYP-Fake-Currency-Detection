import { NextResponse } from 'next/server';
import { getLatest } from '@/lib/rates/rates';

/** GET /api/rates : latest PKR-based rates with the 24-hour change. */
export async function GET() {
  try {
    const data = await getLatest();
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    });
  } catch (e) {
    return NextResponse.json({ error: `Rates are unavailable right now. ${String(e)}` }, { status: 503 });
  }
}
