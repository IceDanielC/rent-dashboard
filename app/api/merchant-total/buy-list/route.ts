import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getApiHeaders } from '@/lib/api-headers'

import { decompressResponse, platformFetch } from '@/lib/platform'

export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const body = await req.json().catch(() => ({}))
    const pageIndex = Number(body.pageIndex) || 1
    const pageSize = Number(body.pageSize) || 20

    const headers = getApiHeaders()

    const res = await platformFetch('https://api.youpin898.com/api/youpin/bff/trade/sale/v1/buy/list', {
      method: 'POST',
      signal: req.signal,
      headers,
      body: JSON.stringify({
        pageSize,
        Version: '5.44.1',
        AppType: '3',
        orderStatus: 340,
        SessionId: headers['DeviceToken'],
        pageIndex,
        Platform: 'ios',
      }),
    })

    const json = (await decompressResponse(res)) as {
      code: number
      data?: {
        total?: number | null
        orderList?: unknown[]
      }
    }

    if (json.code !== 0) {
      return NextResponse.json({ ok: false, error: `code=${json.code}` }, { status: 502 })
    }

    const orderList = json.data?.orderList ?? []
    return NextResponse.json({
      ok: true,
      orderList,
      hasMore: orderList.length === pageSize,
      pageIndex,
    })
  } catch (e) {
    console.error('[merchant-total/buy-list]', e)
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}
