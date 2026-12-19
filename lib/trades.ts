import { fen, netSale } from './money'
// ── 悠悠有品 API 返回结构 ──
export interface ProductDetail {
  commodityName: string
  exteriorName: string
  abrade: string | null
  iconUrl: string
  typeName: string
  rarityName: string
  rarityColor: string
}

export interface BuyOrder {
  orderNo: string
  createOrderTime: number
  finishOrderTime: number
  totalAmount: number
  totalFeeAmount: number | null
  sellerUserName: string
  productDetail: ProductDetail
}

export interface ApiSellOrder {
  orderNo: string
  createOrderTime: number
  finishOrderTime: number
  totalAmount: number // 分
  totalFeeAmount: number | null
  buyerUserName: string
  productDetail: ProductDetail
}

// ── 手动出售记录（本地 DB） ──
export interface DbManualSellOrder {
  id: number
  commodity_name: string
  exterior_name: string
  abrade: string
  sell_price_fen: number
  cost_known: number
  buy_price_fen: number
  finish_time: number
  created_at: string
}

// ── 统一展示行 ──
export interface SellRow {
  key: string
  isManual: boolean
  manualId?: number
  orderNo?: string
  commodityName: string
  exteriorName: string
  abrade: string | null
  iconUrl: string
  sellAmountFen: number
  originalSellAmountFen?: number
  isSellPriceManual?: boolean
  fee?: number | null

  finishOrderTime: number
  buyerUserName: string
}

// ── 工具函数 ──
export function formatTs(ms: number): string {
  if (!ms) return '—'
  const d = new Date(Number(ms) + 8 * 3600_000)
  return d.toISOString().replace('T', ' ').slice(0, 16)
}

export function fen2yuan(fen: number): string {
  return (fen / 100).toFixed(2)
}

export function payout(row: SellRow) {
  return row.fee != null ? (row.sellAmountFen - Number(row.fee)) / 100 : netSale(row.sellAmountFen / 100)
}
export function manualProfit(r: DbManualSellOrder) {
  return r.cost_known ? (fen(netSale(r.sell_price_fen / 100)) - r.buy_price_fen) / 100 : null
}
