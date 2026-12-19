import { NextResponse } from 'next/server'
import { createSession, endSession, sameOrigin, sessionCookie, validCredentials } from '@/lib/access'

function error(message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
}

function setSession(req: Request, token: string, maxAge?: number) {
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.set(sessionCookie, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https',
    path: '/',
    maxAge,
  })
  return res
}

export async function POST(req: Request) {
  if (!sameOrigin(req.headers)) return error('请在本站登录', 403)
  if (!process.env.DASHBOARD_PASSWORD) return error('尚未设置管理员密码，请先配置 DASHBOARD_PASSWORD', 503)
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return error('请求格式错误', 400)
  const body = await req.json().catch(() => null)
  if (!validCredentials(body?.username, body?.password)) return error('用户名或密码不正确', 401)

  const remember = body.remember === true
  const { token, seconds } = createSession(remember)
  endSession(req.headers)
  return setSession(req, token, remember ? seconds : undefined)
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req.headers)) return error('请在本站退出登录', 403)
  endSession(req.headers)
  return setSession(req, '', 0)
}
