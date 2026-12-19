import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getDb } from '@/lib/db'
import { matchedCosts } from '@/lib/costs'
import { refreshSales, fetchSellPage } from '@/lib/sell-orders'

export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const body = await req.json().catch(() => ({}))
    const pageIndex = Number(body.pageIndex) || 1
    const pageSize = Number(body.pageSize) || 20

    const db = getDb()
    await refreshSales(db, req.signal)
    const { orders: orderList, total } = await fetchSellPage(pageIndex, pageSize, req.signal)
    const matches = matchedCosts(db)
    const costs = Object.fromEntries(
      orderList.filter((o) => matches[o.orderNo]).map((o) => [o.orderNo, matches[o.orderNo]]),
    )
    return NextResponse.json({
      ok: true,
      orderList,
      costs,
      hasMore: total != null && total > 0 ? pageIndex * pageSize < total : orderList.length === pageSize,
      pageIndex,
    })
  } catch (e) {
    console.error('[merchant-total/sell-list]', e)
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}
