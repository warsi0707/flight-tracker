import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const flightIata = searchParams.get('flight_iata')?.trim().toUpperCase()

  if (!flightIata) {
    return NextResponse.json(
      { error: { code: 'missing_param', message: 'flight_iata query parameter is required.' } },
      { status: 400 },
    )
  }

  // Prefer server-only AVIATION_KEY; fall back to NEXT_PUBLIC_ if user set that
  const API_KEY = process.env.AVIATION_KEY ?? process.env.NEXT_PUBLIC_AVIATION_KEY
  if (!API_KEY) {
    return NextResponse.json(
      { error: { code: 'no_api_key', message: 'API key not configured. Add AVIATION_KEY to your .env.local file.' } },
      { status: 500 },
    )
  }

  try {
    // Aviationstack free tier only supports HTTP — must be called server-side
    const res = await fetch(
      `http://api.aviationstack.com/v1/flights?access_key=${API_KEY}&flight_iata=${encodeURIComponent(flightIata)}`,
      { next: { revalidate: 30 } }, // cache for 30 s
    )
    const data: unknown = await res.json()
    return NextResponse.json(data)
  } catch {
    return NextResponse.json(
      { error: { code: 'upstream_error', message: 'Failed to reach Aviationstack API. Check your internet connection.' } },
      { status: 502 },
    )
  }
}
