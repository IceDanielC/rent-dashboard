import { test } from 'node:test'
import assert from 'node:assert/strict'
import { POST, DELETE } from '@/app/api/session/route'
import { allowed, denied, sessionCookie, sessionExpiry } from './access'
import { dashboardPath, loginPath } from './login-path'
import { getDb } from './db'

const url = 'https://ledger.test/api/session'
const credentials = { username: 'admin', password: 'offline-test' }
function login(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request(url, {
      method: 'POST',
      headers: { host: 'ledger.test', 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  )
}
function withCookie(res: Response) {
  return new Headers({ cookie: 'other=value; ' + res.headers.get('set-cookie')!.split(';')[0] })
}

test('错误密码、账户和未配置密码都不能创建会话，不弹出浏览器登录框', async () => {
  for (const body of [
    null,
    {},
    { ...credentials, username: 'user' },
    { ...credentials, password: 'wrong' },
  ]) {
    const res = await login(body)
    assert.equal(res.status, 401)
    assert.equal(res.headers.has('set-cookie'), false)
    assert.equal(res.headers.has('www-authenticate'), false)
  }
  assert.equal(denied().headers.has('www-authenticate'), false)
  assert.equal(allowed(new Headers({ authorization: 'Basic ' + btoa('admin:offline-test') })), false)
  delete process.env.DASHBOARD_PASSWORD
  try {
    assert.equal((await login(credentials)).status, 503)
  } finally {
    process.env.DASHBOARD_PASSWORD = credentials.password
  }
})

test('只把随机会话放入 HttpOnly Cookie，退出后旧 Cookie 立即失效', async () => {
  const res = await login(credentials, { origin: 'https://ledger.test' })
  assert.equal(res.status, 200)
  const value = res.headers.get('set-cookie')!
  assert.match(value, /HttpOnly/i)
  assert.match(value, /SameSite=Lax/i)
  assert.match(value, /Secure/i)
  assert.doesNotMatch(value, /Max-Age|Expires|offline-test/i)
  assert.deepEqual(await res.json(), { ok: true })
  const headers = withCookie(res)
  assert.equal(allowed(headers), true)
  const ttl = sessionExpiry(headers)! - Date.now()
  assert.ok(ttl > 11 * 3600000 && ttl <= 12 * 3600000)
  const logout = await DELETE(new Request(url, { method: 'DELETE', headers }))
  assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/i)
  assert.equal(allowed(headers), false)
})

test('保持登录有七天期限，拒绝过期、伪造及旧密码会话', async () => {
  const res = await login({ ...credentials, remember: true })
  assert.match(res.headers.get('set-cookie')!, /Max-Age=604800/i)
  const headers = withCookie(res)
  assert.ok(sessionExpiry(headers)! > Date.now() + 6 * 86400000)
  assert.equal(allowed(new Headers({ cookie: sessionCookie + '=' + '0'.repeat(64) })), false)
  process.env.DASHBOARD_PASSWORD = 'changed'
  try {
    assert.equal(allowed(headers), false)
  } finally {
    process.env.DASHBOARD_PASSWORD = credentials.password
  }
  getDb().prepare('UPDATE admin_sessions SET expires = 0').run()
  assert.equal(allowed(headers), false)
})

test('禁止跨站登录、读写和退出，任务身份不能借用管理员 Cookie', async () => {
  const origin = 'https://other.test'
  assert.equal((await login(credentials, { origin })).status, 403)
  const headers = withCookie(await login(credentials))
  headers.set('host', 'ledger.test')
  headers.set('origin', origin)
  assert.equal(allowed(headers), false)
  assert.equal((await DELETE(new Request(url, { method: 'DELETE', headers }))).status, 403)
  headers.delete('origin')
  assert.equal(allowed(headers), true)
  headers.set('authorization', 'Bearer invalid')
  assert.equal(allowed(headers, true), false)
})

test('仅回到原站内看板页面并保留查询条件', () => {
  const path = '/watchlist?q=a%26b&page=2'
  assert.equal(dashboardPath(new URL(loginPath(path), url).searchParams.get('next')), path)
  for (const value of [null, '//other.test', 'https://other.test', '/\\other.test', '/api/stats', '/login'])
    assert.equal(dashboardPath(value), '/')
})
