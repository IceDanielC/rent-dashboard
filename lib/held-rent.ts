import type Database from 'better-sqlite3'
import { refreshSales } from './sell-orders'
import { fen } from './money'

interface Identity {
  name: string
  wear: string | number | null
  asset_id?: string | null
}
interface Rental {
  id?: number
  item_name: string
  wear_value: number | null
  asset_id?: string | null
  msg_time: string
  actual_income: number
}
interface Sale extends Identity {
  time: string
  start?: string
}
interface Asset {
  id: number
  item_name: string
  wear_value: number
  asset_id?: string | null
  buy_time: string
  sell_time: string
  sell_price: number
  buy_price: number
}

export function itemKey(name: string) {
  return name
    .normalize('NFKC')
    .replaceAll('崭新出场', '崭新出厂')
    .replace(/\s|\(★\)/g, '')
    .replace(/\((崭新出厂|略有磨损|久经沙场|破损不堪|战痕累累)\)$/, '')
}
const identity = (r: Rental | Asset) => ({ name: r.item_name, wear: r.wear_value, asset_id: r.asset_id })
const coarse = (n: number) => Number(n.toFixed(6))
const valid = (n: number) => n > 0 && n <= 1
// A rounded CSV value is only a candidate. Never collapse two distinct full floats.
export function matcher(items: Identity[]) {
  const full = new Map<string, Set<number>>()
  const ids = new Map<string, Set<string>>()
  const key = (item: Identity) => itemKey(item.name) + '|' + coarse(Number(item.wear))
  for (const item of items) {
    const n = Number(item.wear),
      k = key(item)
    if (valid(n) && n !== coarse(n)) full.set(k, (full.get(k) ?? new Set<number>()).add(n))
    if (item.asset_id) ids.set(k, (ids.get(k) ?? new Set<string>()).add(item.asset_id))
  }
  return (a: Identity, b: Identity) => {
    if (a.asset_id && b.asset_id) return a.asset_id === b.asset_id
    if (itemKey(a.name) !== itemKey(b.name)) return false
    const x = Number(a.wear),
      y = Number(b.wear)
    if (!valid(x) || !valid(y)) return null
    if (key(a) !== key(b)) return false
    if (x !== coarse(x) && y !== coarse(y) && x !== y) return false
    if ((ids.get(key(a))?.size ?? 0) > 1) return null
    if (x !== coarse(x) && y !== coarse(y)) return true
    return (full.get(key(a))?.size ?? 0) > 1 ? null : true
  }
}

export function calculateHeldRent(rentals: Rental[], sales: Sale[], assets: Asset[] = []) {
  const match = matcher([...rentals.map(identity), ...sales, ...assets.map(identity)])
  // Build an index once. A page of rental rows should not scan every sale for every order.
  const index = new Map<string, Sale[]>()
  const precise = new Map<string, Set<number>>()
  const assetIds = new Map<string, Set<string>>()
  const groupKey = (i: Identity) => itemKey(i.name) + '|' + coarse(Number(i.wear))
  for (const sale of sales) {
    const key = itemKey(sale.name)
    const bucket = index.get(key) ?? []
    bucket.push(sale)
    index.set(key, bucket)
  }
  for (const row of rentals) {
    const i = identity(row)
    if (i.asset_id) assetIds.set(groupKey(i), (assetIds.get(groupKey(i)) ?? new Set()).add(i.asset_id))
    if (valid(Number(i.wear)) && coarse(Number(i.wear)) !== Number(i.wear)) {
      const key = groupKey(i)
      precise.set(key, (precise.get(key) ?? new Set()).add(Number(i.wear)))
    }
  }
  const totals: Record<string, number | null> = Object.create(null)
  const excluded: Record<string, number> = Object.create(null)
  const latest: Record<string, string> = Object.create(null)
  const states: Record<number, 'sold' | 'review' | 'held'> = {}
  const groups = new Map<string, Set<string>>()
  const income = new Map<number, number>()
  const review = new Map<number, string>()
  const reviewMemo = new Map<number, number>()
  const suggestions = new Map<number, Set<string>>()
  let pending = 0,
    held = 0,
    sold = 0
  for (const r of rentals) {
    const name = r.item_name,
      item = identity(r),
      amount = fen(r.actual_income),
      time = r.msg_time?.replace('T', ' ')
    const owners = assets.filter(
      (a) =>
        time >= a.buy_time &&
        (!a.sell_price || time <= a.sell_time + ' 23:59:59') &&
        match(item, identity(a)) !== false,
    )
    const candidates = (index.get(itemKey(item.name)) ?? []).filter(
      (s) => (!s.start || time >= s.start) && time <= s.time && match(item, s) !== false,
    )
    const confirmed = candidates
      .filter((s) => match(item, s) === true)
      .sort((a, b) => a.time.localeCompare(b.time))
    const grade = (s: string) => s.match(/(崭新出厂|略有磨损|久经沙场|破损不堪|战痕累累)/)?.[1]
    const conflict = owners.some(
      (a) => grade(a.item_name) && grade(name) && grade(a.item_name) !== grade(name),
    )
    const unclear =
      conflict ||
      !time ||
      owners.length > 1 ||
      owners.some((a) => match(item, identity(a)) === null) ||
      (!confirmed.length && candidates.length > 0)
    const state = unclear ? 'review' : confirmed.length ? 'sold' : 'held'
    if (r.id != null) states[r.id] = state
    if (unclear) {
      pending += amount
      for (const a of owners) {
        if (conflict && owners.length === 1 && match(item, identity(a)) === true) {
          const names = suggestions.get(a.id) ?? new Set<string>()
          names.add(name)
          suggestions.set(a.id, names)
        }
        reviewMemo.set(a.id, (reviewMemo.get(a.id) ?? 0) + amount)
        review.set(
          a.id,
          conflict
            ? '登记外观与租单不符，请核对 ' + name
            : owners.length > 1
              ? '同一租单匹配多条持有记录，请检查日期'
              : '磨损缺失或匹配不唯一，请核对完整磨损',
        )
      }
      totals[name] = null
      continue
    }
    const owner = owners[0]
    if (owner) {
      if (!owner.sell_price && confirmed.length)
        review.set(owner.id, '已匹配出售记录，请核对手工登记的卖价与日期')
      else income.set(owner.id, (income.get(owner.id) ?? 0) + amount)
    }
    if (totals[name] === undefined) totals[name] = 0
    if (confirmed.length) {
      sold += amount
      excluded[name] = (excluded[name] ?? 0) + amount
      if (!latest[name] || latest[name] < confirmed[0].time) latest[name] = confirmed[0].time
    } else {
      held += amount
      if (totals[name] !== null) totals[name] += amount
      const group = groups.get(name) ?? new Set<string>()
      const preciseSet = precise.get(groupKey(item))
      const normalized = preciseSet?.size === 1 ? Array.from(preciseSet)[0] : Number(item.wear)
      const ids = assetIds.get(groupKey(item))
      group.add(
        ids?.size === 1
          ? 'id:' + Array.from(ids)[0]
          : item.asset_id
            ? 'id:' + item.asset_id
            : 'wear:' + normalized,
      )
      groups.set(name, group)
    }
  }
  for (const name of Object.keys(totals)) if (totals[name] !== null) totals[name] /= 100
  for (const name of Object.keys(excluded)) excluded[name] /= 100
  return {
    totals,
    excluded,
    latest,
    counts: Object.fromEntries(Array.from(groups, ([name, set]) => [name, set.size])),
    states,
    balance: { held: held / 100, sold: sold / 100, pending: pending / 100 },
    assets: assets.map((a) => ({
      ...a,
      sell_time: a.sell_price ? a.sell_time : null,
      rent_income: (income.get(a.id) ?? 0) / 100,
      needs_review: review.has(a.id),
      review_reason: review.get(a.id),
      suggested_name: suggestions.get(a.id)?.size === 1 ? Array.from(suggestions.get(a.id)!)[0] : undefined,
      review_amount: (reviewMemo.get(a.id) ?? 0) / 100,
    })),
  }
}

export function ledger(db: Database.Database) {
  const rentals = db
    .prepare('SELECT id,item_name,wear_value,msg_time,actual_income,asset_id FROM records')
    .all() as Rental[]
  const assets = db.prepare('SELECT * FROM assets ORDER BY buy_time DESC').all() as Asset[]
  const sales = db
    .prepare(
      `
 SELECT name,wear,datetime(time/1000,'unixepoch','+8 hours') AS time,asset_id FROM platform_sales
 UNION ALL SELECT commodity_name,abrade,datetime(finish_time/1000,'unixepoch','+8 hours'),NULL FROM sell_manual_orders
 `,
    )
    .all() as Sale[]
  for (const a of assets)
    if (a.sell_price > 0) sales.push({ ...identity(a), start: a.buy_time, time: a.sell_time + ' 23:59:59' })
  return calculateHeldRent(rentals, sales, assets)
}
export async function getHeldRent(db: Database.Database, names: string[], signal: AbortSignal) {
  if (names.length) await refreshSales(db, signal)
  const { totals, excluded, counts, latest } = ledger(db)
  const select = <T>(data: Record<string, T>) =>
    Object.fromEntries(names.filter((n) => Object.hasOwn(data, n)).map((n) => [n, data[n]]))
  return {
    totals: select(totals),
    excluded: select(excluded),
    counts: select(counts),
    latest: select(latest),
  }
}
