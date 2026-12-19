import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getDb } from '@/lib/db'
import { netRent } from '@/lib/money'
import { ledger } from '@/lib/held-rent'
import type { RentRecord, RecordsResponse } from '@/lib/types'

export async function POST(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const body = await req.json()
    if (body.restore) {
      const saved = db.prepare('SELECT record FROM ignored_orders WHERE order_no=?').get(body.restore) as
        { record: string } | undefined
      if (!saved) return NextResponse.json({ error: '未找到忽略记录' }, { status: 404 })
      db.transaction(() => {
        const row = JSON.parse(saved.record)
        db.prepare(
          'INSERT INTO records(msg_time,msg_type,order_no,item_name,wear_level,wear_value,income,actual_income,lease_days,order_status,asset_id) VALUES (@msg_time,@msg_type,@order_no,@item_name,@wear_level,@wear_value,@income,@actual_income,@lease_days,@order_status,@asset_id)',
        ).run(row)
        db.prepare('DELETE FROM ignored_orders WHERE order_no=?').run(body.restore)
      })()
      return NextResponse.json({ ok: true })
    }
    const {
      msg_time,
      msg_type,
      order_no,
      item_name,
      wear_level,
      wear_value,
      income,
      actual_income,
      lease_days,
      order_status,
    } = body

    if (
      ![income ?? 0, actual_income ?? 0, wear_value ?? 0, lease_days ?? 0].every(
        (v) => Number.isFinite(Number(v)) && Number(v) >= 0,
      ) ||
      Number(wear_value) > 1
    )
      return NextResponse.json({ error: '请检查租金、天数和磨损值' }, { status: 400 })
    if (!msg_time || !order_no) {
      return NextResponse.json({ error: '缺少必填字段：msg_time、order_no' }, { status: 400 })
    }

    if (db.prepare('SELECT 1 FROM ignored_orders WHERE order_no=?').get(order_no))
      return NextResponse.json({ error: '该订单已忽略，请先恢复' }, { status: 409 })
    const result = db
      .prepare(
        `
      INSERT OR IGNORE INTO records
        (msg_time, msg_type, order_no, item_name, wear_level, wear_value, income, actual_income, lease_days, order_status)
      VALUES
        (@msg_time, @msg_type, @order_no, @item_name, @wear_level, @wear_value, @income, @actual_income, @lease_days, @order_status)
    `,
      )
      .run({
        msg_time: msg_time ?? '',
        msg_type: msg_type ?? '',
        order_no: order_no ?? '',
        item_name: item_name ?? '',
        wear_level: wear_level ?? '',
        wear_value: parseFloat(wear_value ?? '0') || 0,
        income: parseFloat(income ?? '0') || 0,
        actual_income: actual_income == null ? netRent(Number(income) || 0) : Number(actual_income),
        lease_days: parseInt(lease_days ?? '0') || 0,
        order_status: order_status ?? '',
      })

    if (result.changes === 0) {
      return NextResponse.json({ error: `订单号 ${order_no} 已存在` }, { status: 409 })
    }
    db.prepare('INSERT OR IGNORE INTO manual_edits VALUES(?)').run(order_no)
    return NextResponse.json({ ok: true, id: result.lastInsertRowid })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const body = await req.json()
    const old = db.prepare('SELECT * FROM records WHERE id=?').get(body.id ?? null) as RentRecord | undefined
    if (!old) return NextResponse.json({ error: '记录不存在' }, { status: 404 })
    const {
      id,
      msg_time,
      msg_type,
      item_name,
      wear_level,
      wear_value,
      income,
      actual_income,
      lease_days,
      order_status,
    } = { ...old, ...body }

    if (!id) {
      return NextResponse.json({ error: '缺少参数 id' }, { status: 400 })
    }

    if (
      !msg_time ||
      !Number.isFinite(Number(income)) ||
      !Number.isFinite(Number(actual_income)) ||
      Number(actual_income) < 0 ||
      Number(income) < 0 ||
      !(Number(wear_value) >= 0 && Number(wear_value) <= 1)
    )
      return NextResponse.json({ error: '请检查日期、金额和磨损值' }, { status: 400 })
    const result = db
      .prepare(
        `
      UPDATE records SET
        msg_time      = @msg_time,
        msg_type      = @msg_type,
        item_name     = @item_name,
        wear_level    = @wear_level,
        wear_value    = @wear_value,
        income        = @income,
        actual_income = @actual_income,
        lease_days    = @lease_days,
        order_status  = @order_status
      WHERE id = @id
    `,
      )
      .run({
        id,
        msg_time: msg_time ?? '',
        msg_type: msg_type ?? '',
        item_name: item_name ?? '',
        wear_level: wear_level ?? '',
        wear_value: parseFloat(wear_value ?? '0') || 0,
        income: parseFloat(income ?? '0') || 0,
        actual_income:
          body.actual_income == null && income !== old.income
            ? netRent(Number(income))
            : Number(actual_income),
        lease_days: parseInt(lease_days ?? '0') || 0,
        order_status: order_status ?? '',
      })

    if (result.changes === 0) {
      return NextResponse.json({ error: '记录不存在' }, { status: 404 })
    }
    db.prepare('INSERT OR IGNORE INTO manual_edits VALUES (?)').run(old.order_no)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error(e)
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
    const result = db.transaction(() => {
      const old = db.prepare('SELECT * FROM records WHERE id=?').get(id) as RentRecord | undefined
      if (old)
        db.prepare('INSERT OR REPLACE INTO ignored_orders VALUES(?,?)').run(old.order_no, JSON.stringify(old))
      return db.prepare('DELETE FROM records WHERE id = ?').run(id)
    })()
    if (result.changes === 0) {
      return NextResponse.json({ error: '记录不存在' }, { status: 404 })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

const SORT_WHITELIST = new Set([
  'msg_time',
  'msg_type',
  'item_name',
  'wear_level',
  'wear_value',
  'income',
  'actual_income',
  'lease_days',
  'order_status',
])

export async function GET(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const p = req.nextUrl.searchParams

    const dateFrom = p.get('dateFrom') || ''
    const dateTo = p.get('dateTo') || ''
    const msgType = p.get('msgType') || ''
    const keyword = p.get('keyword') || ''
    const orderNo = p.get('orderNo') || ''
    const wearLevel = p.get('wearLevel') || ''
    const wearValueMin = p.get('wearValueMin') || ''
    const wearValueMax = p.get('wearValueMax') || ''
    const orderStatus = p.get('orderStatus') || ''
    const sortKey = SORT_WHITELIST.has(p.get('sortKey') || '') ? p.get('sortKey')! : 'msg_time'
    const sortDir = p.get('sortDir') === 'asc' ? 'ASC' : 'DESC'
    const page = Math.max(1, parseInt(p.get('page') || '1'))
    const pageSize = Math.min(100, Math.max(1, parseInt(p.get('pageSize') || '20')))

    const conditions: string[] = []
    const params: Record<string, string | number> = {}

    if (dateFrom) {
      conditions.push('DATE(msg_time) >= @dateFrom')
      params.dateFrom = dateFrom
    }
    if (dateTo) {
      conditions.push('DATE(msg_time) <= @dateTo')
      params.dateTo = dateTo
    }
    if (msgType) {
      conditions.push('msg_type = @msgType')
      params.msgType = msgType
    }
    if (keyword) {
      conditions.push('item_name LIKE @keyword')
      params.keyword = `%${keyword}%`
    }
    if (orderNo) {
      conditions.push('order_no LIKE @orderNo')
      params.orderNo = `%${orderNo}%`
    }
    if (orderStatus === '未确认') {
      conditions.push("COALESCE(order_status,'') NOT IN ('完成','已完成')")
    } else if (orderStatus === '未记录') {
      conditions.push("COALESCE(order_status,'')=''")
    } else if (orderStatus) {
      conditions.push('order_status = @orderStatus')
      params.orderStatus = orderStatus
    }
    if (wearValueMin) {
      conditions.push('ROUND(wear_value,6) >= @wearValueMin')
      params.wearValueMin = parseFloat(wearValueMin)
    }
    if (wearValueMax) {
      conditions.push('ROUND(wear_value,6) <= @wearValueMax')
      params.wearValueMax = parseFloat(wearValueMax)
    }

    // 磨损等级多选（逗号分隔）
    const wearLevels = wearLevel ? wearLevel.split(',').filter(Boolean) : []
    let wearClause = ''
    if (wearLevels.length > 0) {
      wearClause = `wear_level IN (${wearLevels.map((_, i) => `@w${i}`).join(',')})`
      wearLevels.forEach((w, i) => {
        params[`w${i}`] = w
      })
    }

    const where = [...conditions, ...(wearClause ? [wearClause] : [])].join(' AND ')
    const whereSQL = where ? `WHERE ${where}` : ''

    // 总数 + 合计
    const countRow = db
      .prepare(
        `SELECT COUNT(*) as total, SUM(income) as fi, SUM(actual_income) as fa FROM records ${whereSQL}`,
      )
      .get(params) as {
      total: number
      fi: number | null
      fa: number | null
    }
    const total = countRow.total
    const filteredIncome = Number((countRow.fi ?? 0).toFixed(2))
    const filteredActual = Number((countRow.fa ?? 0).toFixed(2))

    // 分页数据
    const offset = (page - 1) * pageSize
    const records = db
      .prepare(
        `SELECT * FROM records ${whereSQL} ORDER BY ${sortKey} ${sortDir}, id DESC LIMIT @pageSize OFFSET @offset`,
      )
      .all({ ...params, pageSize, offset }) as RentRecord[]

    const { states } = ledger(db)
    for (const r of records) r.ownership = states[r.id]
    const ignored = (db.prepare('SELECT order_no FROM ignored_orders').all() as { order_no: string }[]).map(
      (r) => r.order_no,
    )
    const resp: RecordsResponse = {
      ignored,
      records,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      filteredIncome,
      filteredActual,
    }
    return NextResponse.json(resp)
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
