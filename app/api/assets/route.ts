import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { ledger } from '@/lib/held-rent'
import { getDb } from '@/lib/db'

export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()

    const { assets, balance } = ledger(db)
    return NextResponse.json({ ok: true, assets, balance })
  } catch (e) {
    console.error('[assets GET]', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const { item_name, wear_value, buy_time, sell_time, buy_price, sell_price } = await req.json()

    if (!item_name || buy_time == null || buy_price == null) {
      return NextResponse.json({ error: '缺少必填字段：item_name、buy_time、buy_price' }, { status: 400 })
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(buy_time) ||
      (Number(sell_price) > 0 && (!sell_time || sell_time < buy_time)) ||
      !(Number(buy_price) >= 0) ||
      !(Number(sell_price ?? 0) >= 0) ||
      !(Number(wear_value) >= 0 && Number(wear_value) <= 1)
    )
      return NextResponse.json({ error: '请检查买卖日期、价格和磨损值' }, { status: 400 })
    const result = db
      .prepare(
        `
      INSERT INTO assets (item_name, wear_value, buy_time, sell_time, buy_price, sell_price)
      VALUES (@item_name, @wear_value, @buy_time, @sell_time, @buy_price, @sell_price)
    `,
      )
      .run({
        item_name,
        wear_value: parseFloat(wear_value ?? '0') || 0,
        buy_time,
        sell_time: Number(sell_price) > 0 ? sell_time : '',
        buy_price: parseFloat(buy_price) || 0,
        sell_price: parseFloat(sell_price ?? '0') || 0,
      })

    return NextResponse.json({ ok: true, id: result.lastInsertRowid })
  } catch (e) {
    console.error('[assets POST]', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const { id, item_name, wear_value, buy_time, sell_time, buy_price, sell_price } = await req.json()

    if (!id) {
      return NextResponse.json({ error: '缺少参数 id' }, { status: 400 })
    }
    if (!item_name || buy_time == null || buy_price == null) {
      return NextResponse.json({ error: '缺少必填字段：item_name、buy_time、buy_price' }, { status: 400 })
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(buy_time) ||
      (Number(sell_price) > 0 && (!sell_time || sell_time < buy_time)) ||
      !(Number(buy_price) >= 0) ||
      !(Number(sell_price ?? 0) >= 0) ||
      !(Number(wear_value) >= 0 && Number(wear_value) <= 1)
    )
      return NextResponse.json({ error: '请检查买卖日期、价格和磨损值' }, { status: 400 })
    const result = db
      .prepare(
        `
      UPDATE assets
      SET item_name = @item_name,
          wear_value = @wear_value,
          buy_time = @buy_time,
          sell_time = @sell_time,
          buy_price = @buy_price,
          sell_price = @sell_price
      WHERE id = @id
    `,
      )
      .run({
        id,
        item_name,
        wear_value: parseFloat(wear_value ?? '0') || 0,
        buy_time,
        sell_time: Number(sell_price) > 0 ? sell_time : '',
        buy_price: parseFloat(buy_price) || 0,
        sell_price: parseFloat(sell_price ?? '0') || 0,
      })

    if (result.changes === 0) {
      return NextResponse.json({ error: '记录不存在' }, { status: 404 })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[assets PUT]', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const id = req.nextUrl.searchParams.get('id')
    if (!id) {
      return NextResponse.json({ error: '缺少参数 id' }, { status: 400 })
    }
    const result = db.prepare('DELETE FROM assets WHERE id = ?').run(id)
    if (result.changes === 0) {
      return NextResponse.json({ error: '记录不存在' }, { status: 404 })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[assets DELETE]', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
