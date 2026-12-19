import { getApiHeaders } from './api-headers'

import { decompressResponse, platformFetch } from './platform'

export interface SellOrder {
  orderNo: string
  finishOrderTime: number
  productDetail: { commodityName: string; abrade: string | null; assetId?: string }
}

export async function fetchSellPage(pageIndex: number, pageSize: number, signal?: AbortSignal) {
  const headers = getApiHeaders()

  const res = await platformFetch('https://api.youpin898.com/api/youpin/bff/trade/sale/v1/sell/list', {
    method: 'POST',
    headers,
    signal,
    cache: 'no-store',
    body: JSON.stringify({
      pageSize,
      Version: '5.44.1',
      AppType: '3',
      orderStatus: 340,
      SessionId: headers['DeviceToken'],
      pageIndex,
      Platform: 'ios',
    }),
  })

  const json = (await decompressResponse(res)) as {
    code: number
    data?: {
      total?: number | null
      orderList?: SellOrder[]
    }
  }

  if (
    json.code === 0 &&
    Number(json.data?.total) === 0 &&
    json.data?.total != null &&
    json.data.orderList == null
  )
    return { orders: [], total: 0 }
  if (json.code !== 0 || !Array.isArray(json.data?.orderList)) {
    throw new Error(`出售订单查询失败 code=${json.code}`)
  }
  return { orders: json.data.orderList, total: json.data.total }
}

export async function fetchSales(signal: AbortSignal, known?: Set<string>) {
  const pageSize = 100
  const sales: SellOrder[] = []
  const seen = new Set<string>()
  for (let page = 1; ; page++) {
    const { orders: batch, total } = await fetchSellPage(page, pageSize, signal)
    for (const order of batch) {
      if (
        !order.orderNo ||
        seen.has(order.orderNo) ||
        !order.productDetail?.commodityName ||
        !(Number(order.finishOrderTime) > 0)
      ) {
        throw new Error('出售订单重复或信息不完整')
      }
      seen.add(order.orderNo)
      sales.push(order)
    }
    // All trades in this batch already exist in our last complete snapshot.
    if (
      known?.size &&
      batch.length &&
      batch.every((o) => known.has(String(o.orderNo))) &&
      total != null &&
      known.size + sales.filter((o) => !known.has(String(o.orderNo))).length === Number(total)
    )
      return sales
    // 平台可能限制每页条数，优先按返回的总数判断，避免漏掉较早的出售。
    if (total != null && total > 0) {
      if (sales.length >= total) return sales
      if (!batch.length) throw new Error('出售订单分页不完整')
    } else if (batch.length < pageSize || (known?.size && batch.every((o) => known.has(String(o.orderNo))))) {
      return sales
    }
  }
}

import type Database from 'better-sqlite3'
export async function refreshSales(db: Database.Database, signal: AbortSignal) {
  const known = new Set(
    (db.prepare('SELECT order_no FROM platform_sales').all() as { order_no: string }[]).map(
      (o) => o.order_no,
    ),
  )
  const rows = await fetchSales(signal, known)
  const insert = db.prepare('INSERT OR REPLACE INTO platform_sales VALUES(?,?,?,?,?)')
  db.transaction(() => {
    for (const o of rows)
      insert.run(
        String(o.orderNo),
        o.productDetail.commodityName,
        o.productDetail.abrade ?? null,
        Number(o.finishOrderTime),
        o.productDetail.assetId ?? null,
      )
    db.prepare("INSERT OR REPLACE INTO meta VALUES('sales_at',?)").run(new Date().toISOString())
  })()
}
