import type Database from 'better-sqlite3'
import { matcher, itemKey } from './held-rent'

type Trade = {
  order_no: string
  name: string
  wear: string
  time: number
  asset_id?: string
  amount?: number
}
export function pairTrades(sales: Trade[], buys: Trade[]) {
  const match = matcher([...sales, ...buys])
  const grouped = new Map<string, Trade[]>()
  for (const buy of buys) {
    const key = itemKey(buy.name)
    const list = grouped.get(key) ?? []
    list.push(buy)
    grouped.set(key, list)
  }
  const used = new Set<string>()
  const pairs = new Map<string, Trade>()
  const ordered = [...sales].sort((a, b) => a.time - b.time)
  const reserved = new Set<string>()
  const resolved = new Set<string>()
  const available = (s: Trade) =>
    (grouped.get(itemKey(s.name)) ?? []).filter(
      (b) => b.time > 0 && b.time <= s.time && !used.has(b.order_no),
    )
  function assign(s: Trade, b: Trade) {
    used.add(b.order_no)
    if (Number(b.amount) > 0) pairs.set(s.order_no, b)
  }
  // Reserve exact matches first. An earlier sale without an asset ID must not
  // consume a purchase that has an identifiable later sale.
  for (const sale of ordered) {
    if (!sale.asset_id) continue
    const exact = available(sale).filter((b) => b.asset_id === sale.asset_id)
    if (!exact.length) continue
    resolved.add(sale.order_no)
    if (exact.length === 1) assign(sale, exact[0])
    else for (const b of exact) reserved.add(b.order_no)
  }
  for (const sale of ordered) {
    if (resolved.has(sale.order_no)) continue
    const candidates = available(sale).filter((b) => !reserved.has(b.order_no) && match(sale, b) !== false)
    if (candidates.length === 1 && match(sale, candidates[0]) === true) assign(sale, candidates[0])
  }
  return pairs
}
export function matchedCosts(db: Database.Database) {
  const sales = db.prepare('SELECT * FROM platform_sales').all() as Trade[]
  const buys = db
    .prepare(
      'SELECT order_no,commodity_name AS name,abrade AS wear,finish_order_time AS time,total_amount AS amount,asset_id FROM buy_orders',
    )
    .all() as Trade[]
  return Object.fromEntries(
    Array.from(pairTrades(sales, buys), ([id, b]) => [
      id,
      { orderNo: b.order_no, price: Number(b.amount) / 100 },
    ]),
  )
}
