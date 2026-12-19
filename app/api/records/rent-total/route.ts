import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'
import { getHeldRent } from '@/lib/held-rent'
import { PlatformError } from '@/lib/platform'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const body = await req.json()
    const names: string[] = Array.isArray(body.names) ? body.names : []
    if (names.length === 0) {
      return NextResponse.json({ ok: true, totals: {}, excluded: {}, counts: {} })
    }

    const rent = await getHeldRent(getDb(), names, req.signal)
    return NextResponse.json({ ok: true, ...rent })
  } catch (e) {
    console.error('[records/rent-total]', e)
    const message = e instanceof PlatformError ? e.message : '租金或出售记录查询失败'
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
