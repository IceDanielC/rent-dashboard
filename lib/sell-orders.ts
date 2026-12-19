import { getApiHeaders } from './api-headers'

import { decompressResponse, PlatformError, platformFetch } from './platform'

export const TRADE_PAGE_SIZE = 20

export interface SellOrder {
  orderNo: string
  finishOrderTime: number
  productDetail: { commodityName: string; abrade: string | null; assetId?: string; assertId?: string }
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('已取消'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error('已取消'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function normalizeAssetId(product?: { assetId?: string | number | null; assertId?: string | number | null }) {
  const id = product?.assetId ?? product?.assertId
  return id != null && String(id).trim() !== '' ? String(id) : null
}

export async function fetchSellPage(
  pageIndex: number,
  pageSize: number,
  signal?: AbortSignal,
  retryBaseMs = 1500,
) {
  const safePageSize = Math.min(TRADE_PAGE_SIZE, Math.max(1, Math.trunc(pageSize) || TRADE_PAGE_SIZE))
  const headers = getApiHeaders()

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await platformFetch('https://api.youpin898.com/api/youpin/bff/trade/sale/v1/sell/list', {
        method: 'POST',
        headers,
        signal,
        cache: 'no-store',
        body: JSON.stringify({
          pageSize: safePageSize,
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
          orderList?: SellOrder[] | null
        }
      }

      if (
        json.code === 0 &&
        Number(json.data?.total) === 0 &&
        json.data?.total != null &&
        json.data.orderList == null
      )
        return { orders: [], total: 0 }
      if (json.code !== 0) {
        throw new PlatformError(
          json.code === 84101
            ? '出售订单查询失败：有品登录已过期，请更新凭证'
            : `出售订单查询失败 code=${json.code}`,
        )
      }
      if (!Array.isArray(json.data?.orderList)) {
        throw new PlatformError(`出售订单列表异常（pageSize=${safePageSize}）`)
      }
      return { orders: json.data.orderList, total: json.data.total }
    } catch (e) {
      if (!(e instanceof PlatformError) || !e.retryable || attempt >= 2 || signal?.aborted) throw e
      await wait(retryBaseMs * (attempt + 1), signal)
    }
  }
}

export async function fetchSales(
  signal: AbortSignal,
  known?: Set<string>,
  options: { delayMs?: number; retryBaseMs?: number } = {},
) {
  const pageSize = TRADE_PAGE_SIZE
  const delayMs = options.delayMs ?? 500
  const retryBaseMs = options.retryBaseMs ?? 1500
  const sales: SellOrder[] = []
  const seen = new Set<string>()
  for (let page = 1; ; page++) {
    if (page > 1 && delayMs > 0) await wait(delayMs, signal)
    const { orders: batch, total } = await fetchSellPage(page, pageSize, signal, retryBaseMs)
    for (const order of batch) {
      if (
        !order.orderNo ||
        seen.has(order.orderNo) ||
        !order.productDetail?.commodityName ||
        !(Number(order.finishOrderTime) > 0)
      ) {
        throw new PlatformError('出售订单重复或信息不完整')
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
      if (!batch.length) throw new PlatformError('出售订单分页不完整')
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
        normalizeAssetId(o.productDetail),
      )
    db.prepare("INSERT OR REPLACE INTO meta VALUES('sales_at',?)").run(new Date().toISOString())
  })()
}
