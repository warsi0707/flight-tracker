'use client'

import { useState } from 'react'

// ─── Aviationstack API Response Shape ─────────────────────────────────────────

interface AviationEndpoint {
  airport: string | null
  timezone: string | null
  iata: string | null
  terminal: string | null
  gate: string | null
  baggage?: string | null
  delay: number | null
  scheduled: string | null
  estimated: string | null
  actual: string | null
  actual_runway: string | null
  estimated_runway: string | null
}

interface AviationFlight {
  flight_date: string | null
  flight_status: string
  departure: AviationEndpoint
  arrival: AviationEndpoint
  airline: { name: string | null; iata: string | null; icao: string | null }
  flight: { number: string | null; iata: string | null; icao: string | null; codeshared: unknown }
  aircraft: { registration: string | null; iata: string | null; icao: string | null; icao24: string | null } | null
  live: {
    updated: string
    latitude: number
    longitude: number
    altitude: number        // metres
    direction: number       // degrees
    speed_horizontal: number // km/h
    speed_vertical: number
    is_ground: boolean
  } | null
}

interface AviationResponse {
  pagination?: { limit: number; offset: number; count: number; total: number }
  data?: AviationFlight[]
  error?: { code: string; message: string }
}

// ─── UI Display Types ─────────────────────────────────────────────────────────

type FlightStatus = 'En Route' | 'Scheduled' | 'Landed' | 'Delayed' | 'Cancelled'

interface AirportDisplay {
  iata: string
  city: string
  airport: string
  terminal: string
  gate: string
  baggage: string
  scheduled: string
  actualOrEst: string
  actualOrEstLabel: 'Actual' | 'Estimated'
  date: string
  tzLabel: string
  delay: number
}

interface FlightDisplay {
  flightNumber: string
  flightDate: string
  airline: string
  aircraftType: string
  registration: string
  status: FlightStatus
  // live telemetry — null when not provided by API
  altitude: number | null    // feet
  speed: number | null       // knots
  heading: number | null     // degrees
  hasLiveData: boolean
  // timing
  progress: number
  timeElapsed: string
  timeRemaining: string
  totalFlightTime: string
  dep: AirportDisplay
  arr: AirportDisplay
}

// ─── Aircraft Code → Full Name Map ───────────────────────────────────────────

const AIRCRAFT_NAMES: Record<string, string> = {
  B735: 'Boeing 737-500', B736: 'Boeing 737-600', B737: 'Boeing 737-700',
  B738: 'Boeing 737-800', B739: 'Boeing 737-900', B38M: 'Boeing 737 MAX 8',
  B39M: 'Boeing 737 MAX 9', B752: 'Boeing 757-200', B753: 'Boeing 757-300',
  B762: 'Boeing 767-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400',
  B772: 'Boeing 777-200', B77L: 'Boeing 777-200LR', B77W: 'Boeing 777-300ER',
  B744: 'Boeing 747-400', B748: 'Boeing 747-8',
  B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10',
  A318: 'Airbus A318', A319: 'Airbus A319', A320: 'Airbus A320',
  A20N: 'Airbus A320neo', A321: 'Airbus A321', A21N: 'Airbus A321neo',
  A332: 'Airbus A330-200', A333: 'Airbus A330-300',
  A338: 'Airbus A330-800neo', A339: 'Airbus A330-900neo',
  A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380-800',
  E170: 'Embraer E170', E175: 'Embraer E175', E190: 'Embraer E190', E195: 'Embraer E195',
  CRJ9: 'Bombardier CRJ-900', CRJ7: 'Bombardier CRJ-700',
  DH8D: 'Bombardier Q400', AT72: 'ATR 72', AT76: 'ATR 72-600',
}

// ─── Helper Functions ─────────────────────────────────────────────────────────

function cityFromTimezone(tz: string | null): string {
  if (!tz) return '—'
  return (tz.split('/').pop() ?? '').replace(/_/g, ' ')
}

function fmtTime(iso: string | null, tz: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleTimeString('en-GB', {
      hour: '2-digit', minute: '2-digit',
      timeZone: tz ?? undefined,
    })
  } catch { return '—' }
}

function fmtDate(iso: string | null, tz: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      timeZone: tz ?? undefined,
    })
  } catch { return '—' }
}

function fmtTz(tz: string | null): string {
  if (!tz) return ''
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: tz, timeZoneName: 'shortOffset',
    }).formatToParts(new Date())
    return parts.find(p => p.type === 'timeZoneName')?.value ?? ''
  } catch { return '' }
}

function fmtMs(ms: number): string {
  if (ms <= 0) return '—'
  const total = Math.round(ms / 60000)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

function calcTiming(f: AviationFlight) {
  const schDep = f.departure.scheduled
  const schArr = f.arrival.scheduled
  const totalMs =
    schDep && schArr
      ? new Date(schArr).getTime() - new Date(schDep).getTime()
      : null
  const totalFlightTime = totalMs && totalMs > 0 ? fmtMs(totalMs) : '—'

  if (f.flight_status === 'landed') {
    return { progress: 100, timeElapsed: totalFlightTime, timeRemaining: '—', totalFlightTime }
  }

  if (f.flight_status !== 'active') {
    return { progress: 0, timeElapsed: '—', timeRemaining: totalFlightTime, totalFlightTime }
  }

  const depMs = new Date(
    f.departure.actual_runway ?? f.departure.actual ?? f.departure.scheduled ?? '',
  ).getTime()
  const arrMs = new Date(f.arrival.estimated ?? f.arrival.scheduled ?? '').getTime()

  if (isNaN(depMs) || isNaN(arrMs)) {
    return { progress: 0, timeElapsed: '—', timeRemaining: totalFlightTime, totalFlightTime }
  }

  const now = Date.now()
  const total = arrMs - depMs
  const elapsed = now - depMs
  const progress = total > 0 ? Math.min(100, Math.max(0, Math.round((elapsed / total) * 100))) : 0

  return {
    progress,
    timeElapsed: fmtMs(Math.max(0, elapsed)),
    timeRemaining: fmtMs(Math.max(0, arrMs - now)),
    totalFlightTime,
  }
}

function mapStatus(f: AviationFlight): FlightStatus {
  switch (f.flight_status) {
    case 'active':    return 'En Route'
    case 'landed':    return 'Landed'
    case 'cancelled':
    case 'incident':  return 'Cancelled'
    case 'diverted':  return 'Delayed'
    case 'scheduled': return (f.departure.delay ?? 0) > 0 ? 'Delayed' : 'Scheduled'
    default:          return 'Scheduled'
  }
}

function toAirportDisplay(ep: AviationEndpoint, kind: 'dep' | 'arr'): AirportDisplay {
  const displayTime =
    kind === 'dep'
      ? ep.actual ?? ep.estimated ?? ep.scheduled
      : ep.estimated ?? ep.actual ?? ep.scheduled

  return {
    iata:              ep.iata     ?? '—',
    city:              cityFromTimezone(ep.timezone),
    airport:           ep.airport  ?? '—',
    terminal:          ep.terminal ?? '—',
    gate:              ep.gate     ?? '—',
    baggage:           ep.baggage  ?? '—',
    scheduled:         fmtTime(ep.scheduled,   ep.timezone),
    actualOrEst:       fmtTime(displayTime,    ep.timezone),
    actualOrEstLabel:  ep.actual ? 'Actual' : 'Estimated',
    date:              fmtDate(ep.scheduled,   ep.timezone),
    tzLabel:           fmtTz(ep.timezone),
    delay:             ep.delay ?? 0,
  }
}

function mapToDisplay(f: AviationFlight): FlightDisplay {
  const timing  = calcTiming(f)
  const live    = f.live
  const hasLive = live !== null

  const altFt   = hasLive && !live!.is_ground ? Math.round(live!.altitude        * 3.28084) : null
  const speedKt = hasLive && !live!.is_ground ? Math.round(live!.speed_horizontal / 1.852)  : null
  const heading  = hasLive ? Math.round(live!.direction) : null

  const aircraftCode = f.aircraft?.iata ?? ''
  const aircraftName = AIRCRAFT_NAMES[aircraftCode] ?? (aircraftCode || 'Unknown')

  return {
    flightNumber:  f.flight.iata ?? `${f.airline.iata ?? ''}${f.flight.number ?? ''}`,
    flightDate:    f.flight_date  ?? '—',
    airline:       f.airline.name ?? '—',
    aircraftType:  aircraftName,
    registration:  f.aircraft?.registration ?? '—',
    status:        mapStatus(f),
    altitude:      altFt,
    speed:         speedKt,
    heading,
    hasLiveData:   hasLive,
    ...timing,
    dep: toAirportDisplay(f.departure, 'dep'),
    arr: toAirportDisplay(f.arrival,   'arr'),
  }
}

// ─── Status Badge Styles ──────────────────────────────────────────────────────

const STATUS_STYLES: Record<
  FlightStatus,
  { bg: string; text: string; border: string; dot: string; pulse: boolean }
> = {
  'En Route': { bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/30', dot: 'bg-emerald-400', pulse: true  },
  Scheduled:  { bg: 'bg-sky-500/10',     text: 'text-sky-400',     border: 'border-sky-500/30',     dot: 'bg-sky-400',     pulse: false },
  Landed:     { bg: 'bg-violet-500/10',  text: 'text-violet-400',  border: 'border-violet-500/30',  dot: 'bg-violet-400',  pulse: false },
  Delayed:    { bg: 'bg-amber-500/10',   text: 'text-amber-400',   border: 'border-amber-500/30',   dot: 'bg-amber-400',   pulse: false },
  Cancelled:  { bg: 'bg-red-500/10',     text: 'text-red-400',     border: 'border-red-500/30',     dot: 'bg-red-400',     pulse: false },
}

// ─── Flight Map SVG ───────────────────────────────────────────────────────────

function FlightMap({ progress, dep, arr }: { progress: number; dep: string; arr: string }) {
  const p0x = 90, p0y = 140, p1x = 350, p1y = 28, p2x = 610, p2y = 140

  const t   = progress / 100
  const px  = (1-t)*(1-t)*p0x + 2*(1-t)*t*p1x + t*t*p2x
  const py  = (1-t)*(1-t)*p0y + 2*(1-t)*t*p1y + t*t*p2y
  const dx  = 2*(1-t)*(p1x-p0x) + 2*t*(p2x-p1x)
  const dy  = 2*(1-t)*(p1y-p0y) + 2*t*(p2y-p1y)
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI
  const showPlane = progress > 0 && progress < 100

  return (
    <svg viewBox="0 0 700 180" className="w-full" preserveAspectRatio="xMidYMid meet" aria-label="Flight route arc">
      <defs>
        <radialGradient id="planeGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%"   stopColor="#38bdf8" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="depGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%"   stopColor="#0ea5e9" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="arrGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%"   stopColor="#a78bfa" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#a78bfa" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="pathGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%"   stopColor="#38bdf8" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#818cf8" stopOpacity="0.9" />
        </linearGradient>
      </defs>

      <rect width="700" height="180" fill="#050c1a" />
      {[100,200,300,400,500,600].map(x => <line key={`v${x}`} x1={x} y1={0} x2={x} y2={180} stroke="#0d2040" strokeWidth="1" />)}
      {[45,90,135].map(y =>           <line key={`h${y}`} x1={0} y1={y} x2={700} y2={y}  stroke="#0d2040" strokeWidth="1" />)}

      {/* dashed full path */}
      <path d={`M ${p0x} ${p0y} Q ${p1x} ${p1y} ${p2x} ${p2y}`} fill="none" stroke="#1e3a5f" strokeWidth="2" strokeDasharray="7 5" />

      {/* gradient completed portion */}
      {progress > 0 && (
        <path d={`M ${p0x} ${p0y} Q ${p1x} ${p1y} ${p2x} ${p2y}`} fill="none" stroke="url(#pathGrad)"
          strokeWidth="2.5" pathLength="100" strokeDasharray={`${progress} 100`} strokeLinecap="round" />
      )}

      {/* departure dot */}
      <circle cx={p0x} cy={p0y} r={20} fill="url(#depGlow)" />
      <circle cx={p0x} cy={p0y} r={7}  fill="#0ea5e9" />
      <circle cx={p0x} cy={p0y} r={11} fill="none" stroke="#0ea5e9" strokeWidth="1" opacity="0.5" />
      <text x={p0x} y={p0y+26} textAnchor="middle" fill="#7dd3fc" fontSize="11" fontFamily="ui-monospace,monospace" fontWeight="700" letterSpacing="1">{dep}</text>

      {/* arrival dot */}
      <circle cx={p2x} cy={p2y} r={20} fill="url(#arrGlow)" />
      <circle cx={p2x} cy={p2y} r={7}  fill={progress === 100 ? '#a78bfa' : '#334155'} />
      <circle cx={p2x} cy={p2y} r={11} fill="none" stroke={progress === 100 ? '#a78bfa' : '#334155'} strokeWidth="1" opacity="0.5" />
      <text x={p2x} y={p2y+26} textAnchor="middle" fill="#7dd3fc" fontSize="11" fontFamily="ui-monospace,monospace" fontWeight="700" letterSpacing="1">{arr}</text>

      {/* plane icon */}
      {showPlane && (
        <>
          <circle cx={px} cy={py} r={22} fill="url(#planeGlow)" />
          <g transform={`translate(${px},${py}) rotate(${ang+90})`}>
            <path d="M0,-11 L2.5,-4 L13,3 L2.5,2 L2,7.5 L4.5,8.5 L0,11 L-4.5,8.5 L-2,7.5 L-2.5,2 L-13,3 L-2.5,-4 Z" fill="#38bdf8" />
          </g>
        </>
      )}

      {/* landed checkmark */}
      {progress === 100 && (
        <g transform={`translate(${p2x},${p2y})`}>
          <circle r={9} fill="#a78bfa" />
          <path d="M-4,0 L-1,3 L5,-4" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  )
}

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({ label, value, unit, icon }: { label: string; value: string; unit: string; icon: string }) {
  return (
    <div className="bg-[#0a1628] border border-[#162640] rounded-2xl p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-slate-500 uppercase tracking-widest font-semibold">{label}</span>
        <span className="text-lg opacity-60">{icon}</span>
      </div>
      <div>
        <p className="text-2xl font-bold text-white font-mono tracking-tight leading-none">{value}</p>
        {unit && <p className="text-xs text-slate-500 mt-1 font-mono">{unit}</p>}
      </div>
    </div>
  )
}

// ─── Airport Card ─────────────────────────────────────────────────────────────

function AirportCard({ type, info }: { type: 'departure' | 'arrival'; info: AirportDisplay }) {
  const isDep      = type === 'departure'
  const dotColor   = isDep ? 'bg-sky-400'    : 'bg-violet-400'
  const accentText = isDep ? 'text-sky-400'  : 'text-violet-400'
  const typeLabel  = isDep ? 'Departure'     : 'Arrival'
  const hasDelay   = info.delay > 0

  return (
    <div className="bg-[#0a1628] border border-[#162640] rounded-2xl p-6 flex flex-col gap-4">
      {/* header */}
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full ${dotColor}`} />
        <span className="text-[10px] text-slate-500 uppercase tracking-widest font-semibold">{typeLabel}</span>
      </div>

      {/* IATA + city + airport */}
      <div className="flex items-start justify-between">
        <div>
          <p className={`text-5xl font-black font-mono tracking-tight ${accentText}`}>{info.iata}</p>
          <p className="text-white font-semibold mt-1">{info.city}</p>
          <p className="text-slate-500 text-xs mt-0.5 leading-relaxed max-w-55">{info.airport}</p>
        </div>
        <div className="text-right shrink-0 ml-4">
          <p className="text-xs text-slate-500">{info.date}</p>
          <p className="text-xs text-slate-600 mt-0.5">{info.tzLabel}</p>
        </div>
      </div>

      <div className="border-t border-[#162640]" />

      {/* times */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-slate-500 text-sm">Scheduled</span>
          <span className="text-white font-mono font-semibold text-sm">{info.scheduled}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500 text-sm">{info.actualOrEstLabel}</span>
          <span className={`font-mono font-semibold text-sm flex items-center gap-1.5 ${hasDelay ? 'text-amber-400' : 'text-emerald-400'}`}>
            {info.actualOrEst}
            {hasDelay && (
              <span className="text-xs bg-amber-500/15 border border-amber-500/30 text-amber-400 px-1.5 py-0.5 rounded-full">
                +{info.delay}m
              </span>
            )}
          </span>
        </div>
      </div>

      {/* terminal / gate / baggage */}
      <div className="flex gap-3 pt-1">
        <div className="flex-1 bg-[#0d1b35] rounded-xl px-4 py-3 border border-[#1e3a5f]">
          <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Terminal</p>
          <p className="text-white font-bold text-lg font-mono">{info.terminal}</p>
        </div>
        <div className="flex-1 bg-[#0d1b35] rounded-xl px-4 py-3 border border-[#1e3a5f]">
          <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Gate</p>
          <p className="text-white font-bold text-lg font-mono">{info.gate}</p>
        </div>
        {!isDep && info.baggage !== '—' && (
          <div className="flex-1 bg-[#0d1b35] rounded-xl px-4 py-3 border border-[#1e3a5f]">
            <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Baggage</p>
            <p className="text-white font-bold text-lg font-mono">{info.baggage}</p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function FlightTracker() {
  const [query,   setQuery]   = useState('')
  const [flight,  setFlight]  = useState<FlightDisplay | null>(null)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState('')

  const handleSearch = async (num?: string) => {
    const q = (num ?? query).trim().toUpperCase()
    if (!q) return
    setError('')
    setLoading(true)
    setFlight(null)
    try {
      const res  = await fetch(`/api/flights?flight_iata=${encodeURIComponent(q)}`)
      const json = (await res.json()) as AviationResponse

      if (json.error) {
        setError(json.error.message)
        return
      }
      if (!json.data || json.data.length === 0) {
        setError(`No flight data found for "${q}". Verify the IATA flight number and try again.`)
        return
      }

      // Take the first result (current / most recent flight)
      setFlight(mapToDisplay(json.data[0]))
    } catch {
      setError('Network error — could not reach the server. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const ss = flight ? STATUS_STYLES[flight.status] : null

  return (
    <div className="min-h-screen bg-[#030b18] text-white selection:bg-sky-500/30">

      {/* ── Header ── */}
      <header className="sticky top-0 z-20 border-b border-[#0f2744] bg-[#030b18]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 24 24" className="w-7 h-7 text-sky-400" fill="currentColor">
              <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
            </svg>
            <span className="text-lg font-bold tracking-tight">Avi<span className="text-sky-400">Track</span></span>
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-500">
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-slate-400 font-medium">Live</span>
            </div>
            <div className="hidden sm:flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
              <span>Aviationstack API</span>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-5 sm:px-8 py-12">

        {/* ── Search ── */}
        <section className="text-center mb-12">
          <p className="text-[10px] text-sky-500 uppercase tracking-[0.25em] font-semibold mb-3">
            Real-Time Flight Tracker
          </p>
          <h1 className="text-3xl sm:text-4xl font-black text-white mb-2 leading-tight">
            Track Any Flight{' '}
            <span className="text-transparent bg-clip-text bg-linear-to-r from-sky-400 to-indigo-400">
              Worldwide
            </span>
          </h1>
          <p className="text-slate-500 text-sm mb-8">
            Enter an IATA flight number to get live status, timing &amp; gate information
          </p>

          <div className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto">
            <div className="relative flex-1">
              <svg viewBox="0 0 24 24" className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" fill="currentColor">
                <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
              </svg>
              <input
                type="text"
                value={query}
                onChange={e  => setQuery(e.target.value.toUpperCase())}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder="e.g. AI302, EK202, UA100"
                maxLength={8}
                className="w-full pl-11 pr-4 py-3.5 bg-[#0a1628] border border-[#162640] hover:border-[#1e3a5f] focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 rounded-xl text-white placeholder-slate-600 focus:outline-none transition-all text-sm font-mono tracking-wider"
              />
            </div>
            <button
              onClick={() => handleSearch()}
              disabled={loading || !query.trim()}
              className="px-7 py-3.5 bg-sky-500 hover:bg-sky-400 active:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 min-w-27.5 shadow-lg shadow-sky-500/20"
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span>Searching…</span>
                </>
              ) : 'Track Flight'}
            </button>
          </div>

          {error && (
            <div className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm max-w-md mx-auto text-left">
              <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 shrink-0">
                <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
              </svg>
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* ── Flight Results ── */}
        {flight && !loading && (
          <div className="space-y-4 flight-results">

            {/* Flight header */}
            <div className="bg-[#0a1628] border border-[#162640] rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4 flex-wrap">
                  <div>
                    <p className="text-3xl font-black font-mono text-white tracking-wider">{flight.flightNumber}</p>
                    <p className="text-slate-500 text-sm mt-0.5">{flight.airline}</p>
                  </div>
                  <div className="h-10 w-px bg-[#162640] hidden sm:block" />
                  <div className={`flex items-center gap-2 px-3.5 py-2 rounded-full border ${ss!.bg} ${ss!.border}`}>
                    <span className={`w-2 h-2 rounded-full ${ss!.dot} ${ss!.pulse ? 'animate-pulse' : ''}`} />
                    <span className={`text-sm font-semibold ${ss!.text}`}>{flight.status}</span>
                  </div>
                </div>
                <div className="flex items-center gap-6 text-sm">
                  <div>
                    <p className="text-[10px] text-slate-600 uppercase tracking-widest mb-1">Aircraft</p>
                    <p className="text-white font-medium">{flight.aircraftType}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-600 uppercase tracking-widest mb-1">Registration</p>
                    <p className="text-white font-mono font-medium">{flight.registration}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-600 uppercase tracking-widest mb-1">Date</p>
                    <p className="text-white font-mono font-medium">{flight.flightDate}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Route + progress */}
            <div className="bg-[#0a1628] border border-[#162640] rounded-2xl overflow-hidden">
              <div className="p-5 sm:p-6">
                <div className="flex items-center gap-3 sm:gap-5 mb-5">
                  {/* dep */}
                  <div className="text-center shrink-0">
                    <p className="text-3xl sm:text-4xl font-black font-mono text-white leading-none">{flight.dep.iata}</p>
                    <p className="text-slate-500 text-xs mt-1 max-w-20 leading-tight">{flight.dep.city}</p>
                  </div>

                  {/* progress bar */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                      <span>{flight.timeElapsed} elapsed</span>
                      <span className="text-sky-400 font-bold text-xs">{flight.progress}%</span>
                      <span>{flight.timeRemaining} remaining</span>
                    </div>
                    <div className="relative h-2 bg-[#0d1b35] rounded-full overflow-hidden border border-[#162640]">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-linear-to-r from-sky-500 via-sky-400 to-indigo-400 transition-all duration-700"
                        style={{ width: `${flight.progress}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mt-2">
                      <span>Dep {flight.dep.scheduled}</span>
                      <span className="text-slate-700">{flight.totalFlightTime} flight</span>
                      <span>Arr {flight.arr.scheduled}</span>
                    </div>
                  </div>

                  {/* arr */}
                  <div className="text-center shrink-0">
                    <p className="text-3xl sm:text-4xl font-black font-mono text-white leading-none">{flight.arr.iata}</p>
                    <p className="text-slate-500 text-xs mt-1 max-w-20 leading-tight">{flight.arr.city}</p>
                  </div>
                </div>
              </div>

              <div className="border-t border-[#0d1b35]">
                <FlightMap progress={flight.progress} dep={flight.dep.iata} arr={flight.arr.iata} />
              </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <StatCard label="Altitude"     value={flight.altitude != null ? flight.altitude.toLocaleString() : '—'} unit="feet"         icon="🏔" />
              <StatCard label="Ground Speed" value={flight.speed    != null ? flight.speed.toString()          : '—'} unit="knots"        icon="💨" />
              <StatCard label="Heading"      value={flight.heading  != null ? `${flight.heading}°`             : '—'} unit=""             icon="🧭" />
              <StatCard label="Flight Time"  value={flight.totalFlightTime}                                            unit="total duration" icon="⏱" />
            </div>

            {/* live data notice when absent */}
            {!flight.hasLiveData && (
              <div className="flex items-center gap-2 px-4 py-3 bg-[#0a1628] border border-[#162640] rounded-xl text-slate-600 text-xs">
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 shrink-0 text-slate-700">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                </svg>
                <span>Live telemetry (altitude, speed, heading) is not available for this flight on the free plan — upgrade your Aviationstack subscription for real-time position data.</span>
              </div>
            )}

            {/* Airport cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <AirportCard type="departure" info={flight.dep} />
              <AirportCard type="arrival"   info={flight.arr} />
            </div>
          </div>
        )}

        {/* ── Empty State ── */}
        {!flight && !loading && !error && (
          <div className="flex flex-col items-center py-24 text-center">
            <div className="w-20 h-20 rounded-full bg-[#0a1628] border border-[#162640] flex items-center justify-center mb-5">
              <svg viewBox="0 0 24 24" className="w-9 h-9 text-slate-600" fill="currentColor">
                <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
              </svg>
            </div>
            <p className="text-slate-400 font-medium mb-1">Ready to track</p>
            <p className="text-slate-600 text-sm">Enter an IATA flight number above and press Track Flight</p>
          </div>
        )}

        {/* ── Skeleton ── */}
        {loading && (
          <div className="space-y-4">
            <div className="bg-[#0a1628] border border-[#162640] rounded-2xl p-5 h-24 skeleton-pulse" />
            <div className="bg-[#0a1628] border border-[#162640] rounded-2xl h-64 skeleton-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[0,1,2,3].map(i => (
                <div key={i} className="bg-[#0a1628] border border-[#162640] rounded-2xl h-24 skeleton-pulse" />
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-[#0a1628] border border-[#162640] rounded-2xl h-64 skeleton-pulse" />
              <div className="bg-[#0a1628] border border-[#162640] rounded-2xl h-64 skeleton-pulse" />
            </div>
          </div>
        )}
      </main>

      {/* ── Footer ── */}
      <footer className="mt-16 border-t border-[#0d1f38] py-6">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-700">
          <span>© 2026 AviTrack — Powered by Aviationstack API</span>
          <span>All times are local to each airport</span>
        </div>
      </footer>
    </div>
  )
}
