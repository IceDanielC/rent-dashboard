import { allowed, denied } from '@/lib/access'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { AUTH_PATH, readAuthConfig } from '@/lib/api-headers'
export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  const { token, cookie } = readAuthConfig()
  return Response.json({
    ok: true,
    hasToken: !!token,
    hasCookie: !!cookie,
    updatedAt: fs.existsSync(AUTH_PATH) ? fs.statSync(AUTH_PATH).mtime : null,
  })
}
export async function POST(req: Request) {
  if (!allowed(req.headers)) return denied()

  try {
    const { token, cookie } = await req.json()
    if (
      ![token, cookie].some((v) => typeof v === 'string' && v.trim()) ||
      [token, cookie].some(
        (v) => v != null && (typeof v !== 'string' || /[\r\n]/.test(v) || v.length > 16384),
      )
    )
      return Response.json({ ok: false, error: '请输入有效凭证' }, { status: 400 })
    const previous = fs.existsSync(AUTH_PATH) ? JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8')) : {}
    const file = AUTH_PATH + '.' + randomUUID()
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...previous,
        ...(token?.trim() ? { token: token.trim() } : {}),
        ...(cookie?.trim() ? { cookie: cookie.trim() } : {}),
      }),
      { mode: 0o600, flag: 'wx' },
    )
    fs.renameSync(file, AUTH_PATH)
    return Response.json({ ok: true })
  } catch {
    return Response.json({ ok: false, error: '保存凭证失败' }, { status: 500 })
  }
}
