import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getDb } from '@/lib/db'

// GET /api/merchant-total/manual-sell-price — 返回所有自定义出售价
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const rows = db.prepare('SELECT order_no, sell_price FROM sell_manual_sell_prices').all() as {
      order_no: string
      sell_price: number
    }[]
    return NextResponse.json({ ok: true, prices: rows })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}

// POST /api/merchant-total/manual-sell-price — upsert { orderNo, sellPrice }
export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const { orderNo, sellPrice } = await req.json()
    if (
      typeof orderNo !== 'string' ||
      !orderNo.trim() ||
      typeof sellPrice !== 'number' ||
      !Number.isFinite(sellPrice) ||
      sellPrice < 0
    ) {
      return NextResponse.json({ ok: false, error: 'invalid params' }, { status: 400 })
    }
    const db = getDb()
    db.prepare(
      `
      INSERT INTO sell_manual_sell_prices (order_no, sell_price, updated_at)
      VALUES (?, ?, datetime('now','localtime'))
      ON CONFLICT(order_no) DO UPDATE SET sell_price = excluded.sell_price, updated_at = excluded.updated_at
    `,
    ).run(orderNo.trim(), sellPrice)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}

// DELETE /api/merchant-total/manual-sell-price — { orderNo }
export async function DELETE(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const { orderNo } = await req.json()
    if (typeof orderNo !== 'string' || !orderNo.trim()) {
      return NextResponse.json({ ok: false, error: 'missing orderNo' }, { status: 400 })
    }
    const db = getDb()
    db.prepare('DELETE FROM sell_manual_sell_prices WHERE order_no = ?').run(orderNo.trim())
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}
