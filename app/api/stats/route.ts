import { readFileSync } from 'node:fs'
import { allowed, denied } from '@/lib/access'
import { getDb } from '@/lib/db'
import { beijing } from '@/lib/money'
import { ledger } from '@/lib/held-rent'
import type { TrendItem } from '@/lib/types'
export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  const db = getDb()
  const day = beijing().slice(0, 10)
  const rows = db
    .prepare(
      'SELECT date(msg_time) as date,SUM(income) income,SUM(actual_income) actual_income,COUNT(*) count FROM records WHERE date(msg_time)<=? GROUP BY date(msg_time) ORDER BY date',
    )
    .all(day) as TrendItem[]
  const read = db.prepare('SELECT value FROM meta WHERE key=?').pluck()
  const start = String(read.get('covered_from') || '')
  const end = String(read.get('covered_until') || '')
  const history = new Map(rows.map((r) => [r.date, r]))
  const trend: TrendItem[] = []
  const today = Date.parse(day)
  for (let t = Math.min(today - 89 * 86400000, Date.parse(rows[0]?.date ?? day)); t <= today; t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10)
    trend.push(
      history.get(date) ?? {
        date,
        income: 0,
        actual_income: 0,
        count: 0,
        missing: !(start && date >= start && date <= end),
      },
    )
  }
  const sum = (n: number, end = trend.length) =>
    trend.slice(end - n, end).reduce((s, r) => s + r.actual_income, 0)
  const base = db
    .prepare(
      `SELECT COUNT(*) total, SUM(income) total_income, SUM(actual_income) total_actual,AVG(income) avg_income,
 SUM(CASE WHEN order_status NOT IN ('完成','已完成') OR order_status IS NULL THEN actual_income ELSE 0 END) unverified FROM records`,
    )
    .get() as object
  const distribution = (field: string) =>
    db
      .prepare(
        'SELECT ' +
          field +
          ',COUNT(*) count,SUM(income) income FROM records GROUP BY ' +
          field +
          ' ORDER BY count DESC',
      )
      .all()
  return Response.json({
    ...base,
    buildId: process.env.NODE_ENV === 'production' ? readFileSync('.next/BUILD_ID', 'utf8').trim() : 'dev',
    today_actual: sum(1),
    recent_30d_actual: sum(30),
    previous: sum(30, trend.length - 30),
    balance: ledger(db).balance,
    trend,
    wear_dist: distribution('wear_level'),
    type_dist: distribution('msg_type'),
  })
}
