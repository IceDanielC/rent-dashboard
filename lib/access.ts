import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { getDb } from './db'

type RequestHeaders = Pick<Headers, 'get'>
export const sessionCookie = 'rent_session'

export function sameOrigin(headers: RequestHeaders) {
  if (headers.get('sec-fetch-site') === 'cross-site') return false
  const origin = headers.get('origin')
  if (!origin) return true
  try {
    const url = new URL(origin)
    if (!['http:', 'https:'].includes(url.protocol)) return false
    // Pin the external origin when the reverse proxy rewrites Host. Ignore client-supplied forwarding headers.
    const publicUrl = process.env.DASHBOARD_ORIGIN
    return publicUrl ? url.origin === new URL(publicUrl).origin : url.host === headers.get('host')
  } catch {
    return false
  }
}

function matches(value: string, expected: string) {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(value), digest(expected))
}

export function validCredentials(username: unknown, password: unknown) {
  const expected = process.env.DASHBOARD_PASSWORD
  return !!expected && username === 'admin' && typeof password === 'string' && matches(password, expected)
}

// Store only a digest. Rotating the dashboard password also invalidates prior sessions.
function sessionId(token: string) {
  return createHmac('sha256', process.env.DASHBOARD_PASSWORD!).update(token).digest('hex')
}

function currentId(headers: RequestHeaders) {
  const token = headers
    .get('cookie')
    ?.split(';')
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(sessionCookie + '='))
    ?.slice(sessionCookie.length + 1)
  return process.env.DASHBOARD_PASSWORD && token && /^[a-f0-9]{64}$/.test(token) ? sessionId(token) : null
}

export function createSession(remember: boolean) {
  const token = randomBytes(32).toString('hex')
  const seconds = (remember ? 7 * 24 : 12) * 3600
  const db = getDb()
  db.prepare('DELETE FROM admin_sessions WHERE expires <= ?').run(Date.now())
  db.prepare('INSERT INTO admin_sessions VALUES (?, ?)').run(sessionId(token), Date.now() + seconds * 1000)
  return { token, seconds }
}

export function endSession(headers: RequestHeaders) {
  const id = currentId(headers)
  if (id) getDb().prepare('DELETE FROM admin_sessions WHERE id = ?').run(id)
}

export function sessionExpiry(headers: RequestHeaders) {
  const id = currentId(headers)
  if (!id) return null
  const expires = getDb().prepare('SELECT expires FROM admin_sessions WHERE id = ?').pluck().get(id)
  return typeof expires === 'number' && expires > Date.now() ? expires : null
}

export function allowed(headers: RequestHeaders, task = false) {
  const auth = headers.get('authorization')
  if (auth?.startsWith('Bearer ')) {
    const secret = process.env.RENT_TASK_SECRET
    return task && !!secret && matches(auth, 'Bearer ' + secret)
  }
  return sameOrigin(headers) && !!sessionExpiry(headers)
}

export function denied() {
  return Response.json(
    { ok: false, error: '登录已失效，请重新登录' },
    { status: 401, headers: { 'Cache-Control': 'no-store' } },
  )
}
