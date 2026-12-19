import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getDb } from '@/lib/db'

interface Row {
  id: number
  commodity_name: string
  exterior_name: string
  abrade: string
  sell_price_fen: number
  buy_price_fen: number
  cost_known: number
  finish_time: number
  created_at: string
}

// GET — 返回全部手动出售记录
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const rows = db.prepare('SELECT * FROM sell_manual_orders ORDER BY finish_time DESC').all() as Row[]
    return NextResponse.json({
      ok: true,
      orders: rows.map((row) => ({
        ...row,
        commodity_name: row.commodity_name.replaceAll('崭新出场', '崭新出厂'),
        exterior_name: row.exterior_name.replaceAll('崭新出场', '崭新出厂'),
      })),
    })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}

// POST — 新增手动出售记录
// body: { commodityName, exteriorName?, abrade?, sellPriceFen, buyPriceFen, finishTime }
export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const body = await req.json()
    const { commodityName, exteriorName = '', abrade = '', sellPriceFen, buyPriceFen, finishTime } = body
    if (
      !commodityName ||
      typeof sellPriceFen !== 'number' ||
      typeof finishTime !== 'number' ||
      !Number.isSafeInteger(sellPriceFen) ||
      sellPriceFen < 0 ||
      (buyPriceFen != null && (!Number.isSafeInteger(buyPriceFen) || buyPriceFen < 0))
    ) {
      return NextResponse.json({ ok: false, error: 'invalid params' }, { status: 400 })
    }
    const db = getDb()
    const result = db
      .prepare(
        `
      INSERT INTO sell_manual_orders (commodity_name, exterior_name, abrade, sell_price_fen, buy_price_fen, finish_time,cost_known)
      VALUES (?, ?, ?, ?, ?, ?,?)
    `,
      )
      .run(
        commodityName.replaceAll('崭新出场', '崭新出厂'),
        exteriorName.replaceAll('崭新出场', '崭新出厂'),
        abrade,
        sellPriceFen,
        buyPriceFen ?? 0,
        finishTime,
        buyPriceFen == null ? 0 : 1,
      )
    return NextResponse.json({ ok: true, id: result.lastInsertRowid })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  const { id, buyPriceFen } = await req.json()
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(buyPriceFen) || buyPriceFen < 0)
    return NextResponse.json({ error: '成本不合法' }, { status: 400 })
  const result = getDb()
    .prepare('UPDATE sell_manual_orders SET buy_price_fen=?,cost_known=1 WHERE id=?')
    .run(buyPriceFen, id)
  return NextResponse.json({ ok: result.changes === 1 })
}
// DELETE — 删除手动出售记录  body: { id }
export async function DELETE(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const { id } = await req.json()
    if (!id) return NextResponse.json({ ok: false, error: 'missing id' }, { status: 400 })
    const db = getDb()
    db.prepare('DELETE FROM sell_manual_orders WHERE id = ?').run(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}
