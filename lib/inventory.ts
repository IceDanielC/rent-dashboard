import { fen, netSale } from './money'
export interface CommodityItem {
  templateId: number
  commodityName: string
  assetBuyPrice: number | null
  assetMergeCount: number
  marketPrice: number | null
  iconUrl: string
  profitAndLossPrice: number | null
  profitAndLossRange: number | null
}

export interface HeldRent {
  total: number
  excluded: number
  soldAt?: string
}

export function inventoryProfit(
  item: Pick<CommodityItem, 'assetBuyPrice' | 'assetMergeCount'>,
  price: number | null | 'loading' | undefined,
  rent: HeldRent | null | undefined,
  percent: boolean,
) {
  if (
    typeof price !== 'number' ||
    price <= 0 ||
    !rent ||
    item.assetBuyPrice == null ||
    item.assetBuyPrice <= 0 ||
    !(item.assetMergeCount > 0)
  )
    return null
  const net = netSale(price)
  const average = rent.total / (item.assetMergeCount || 1)
  const profit = (fen(net) - fen(item.assetBuyPrice)) / 100 + average
  return {
    cost: item.assetBuyPrice,
    value: percent ? (profit / item.assetBuyPrice) * 100 : profit,
    net,
    average,
    rent,
  }
}

// Missing prices must stay distinct from a genuine zero in a profit field.
export function numericQuote(value: unknown, positive = false) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const s = String(value)
    .trim()
    .replace(/^[¥￥]/, '')
    .replace(/%$/, '')
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s)) return null
  const n = Number(s.replaceAll(',', ''))
  return Number.isFinite(n) && (!positive || n > 0) ? n : null
}
type Quotes = ReadonlyMap<number, number | null | 'loading'>
export function estimates(items: CommodityItem[], bids: Quotes, week: Quotes, month: Quotes) {
  const eligible = items.flatMap((i) => {
    const cost = i.assetBuyPrice,
      bid = bids.get(i.templateId)
    const rents = [week.get(i.templateId), month.get(i.templateId)].filter(
      (r): r is number => typeof r === 'number' && r >= 0,
    )
    if (!cost || typeof bid !== 'number' || bid <= 0 || !rents.length) return []
    return [
      {
        count: i.assetMergeCount,
        diff: (fen(bid) - fen(cost)) * i.assetMergeCount,
        rent: Math.min(...rents) * i.assetMergeCount,
        avg: rents.reduce((s, v) => s + v, 0) / rents.length,
      },
    ]
  })
  const diff = (rows: typeof eligible) => rows.reduce((s, r) => s + r.diff, 0) / 100
  const urgent = eligible.filter((r) => r.avg < 0.2),
    suggested = eligible.filter((r) => r.avg < 0.6)
  return {
    types: eligible.length,
    pieces: eligible.reduce((s, r) => s + r.count, 0),
    spread: diff(eligible),
    daily: eligible.reduce((s, r) => s + r.rent, 0) * 0.8,
    urgent: urgent.length,
    urgentSpread: diff(urgent),
    suggested: suggested.length,
    suggestedSpread: diff(suggested),
  }
}
