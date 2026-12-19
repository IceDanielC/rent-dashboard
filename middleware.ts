import { NextRequest, NextResponse } from 'next/server'

export function middleware(req: NextRequest) {
  // The Node layout and API handlers validate the session against SQLite.
  const headers = new Headers(req.headers)
  headers.set('x-dashboard-path', req.nextUrl.pathname + req.nextUrl.search)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
