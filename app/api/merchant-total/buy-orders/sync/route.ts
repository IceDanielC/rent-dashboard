import { allowed, denied } from '@/lib/access'
import { NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getApiHeaders } from '@/lib/api-headers'
import { getDb } from '@/lib/db'

const PAGE_SIZE = TRADE_PAGE_SIZE

import { decompressResponse, platformFetch } from '@/lib/platform'
import { TRADE_PAGE_SIZE } from '@/lib/sell-orders'

interface OrderItem {
  orderNo?: string
  totalAmount?: number
  finishOrderTime?: number
  createOrderTime?: number
  sellerUserName?: string
  productDetail?: {
    commodityName?: string
    exteriorName?: string
    assetId?: string
    abrade?: string | null
    iconUrl?: string
    typeName?: string
    rarityName?: string
    rarityColor?: string
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!allowed(req.headers)) return denied()

  try {
    const db = getDb()
    const insert = db.prepare(`
      INSERT OR IGNORE INTO buy_orders
        (asset_id,order_no, commodity_name, exterior_name, abrade, icon_url,
         type_name, rarity_name, rarity_color,
         total_amount, finish_order_time, create_order_time, seller_user_name)
      VALUES
        (@asset_id,@order_no, @commodity_name, @exterior_name, @abrade, @icon_url,
         @type_name, @rarity_name, @rarity_color,
         @total_amount, @finish_order_time, @create_order_time, @seller_user_name)
    `)

    const seen = new Set<string>()
    const fillId = db.prepare('UPDATE buy_orders SET asset_id=? WHERE order_no=? AND asset_id IS NULL')
    let page = 1
    let added = 0
    let totalFetched = 0

    while (true) {
      const headers = getApiHeaders()
      const res = await platformFetch('https://api.youpin898.com/api/youpin/bff/trade/sale/v1/buy/list', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          pageSize: PAGE_SIZE,
          Version: '5.44.1',
          AppType: '3',
          orderStatus: 340,
          SessionId: headers['DeviceToken'],
          pageIndex: page,
          Platform: 'ios',
        }),
      })

      const json = (await decompressResponse(res)) as {
        code: number
        data?: { orderList?: OrderItem[]; total?: number }
      }

      if (json.code !== 0) {
        return NextResponse.json({ ok: false, error: `code=${json.code} at page ${page}` }, { status: 502 })
      }

      const list = json.data?.orderList
      if (!Array.isArray(list) || (!list.length && totalFetched < Number(json.data?.total)))
        throw new Error('购买分页不完整')
      totalFetched += list.length

      for (const order of list) {
        if (!order.orderNo || seen.has(String(order.orderNo))) throw new Error('买单标识缺失或重复，请重试')
        seen.add(String(order.orderNo))
        const p = order.productDetail ?? {}
        // 有品 buy/list 的 assertId 是 Steam 每次交易都会变化的临时 assetid，不能写入 asset_id 做跨单匹配
        const assetId = p.assetId ?? null
        const result = insert.run({
          asset_id: assetId,
          order_no: order.orderNo,
          commodity_name: p.commodityName ?? '',
          exterior_name: p.exteriorName ?? '',
          abrade: p.abrade ?? '',
          icon_url: p.iconUrl ?? '',
          type_name: p.typeName ?? '',
          rarity_name: p.rarityName ?? '',
          rarity_color: p.rarityColor ?? '',
          total_amount: order.totalAmount ?? 0,
          finish_order_time: order.finishOrderTime ?? null,
          create_order_time: order.createOrderTime ?? null,
          seller_user_name: order.sellerUserName ?? '',
        })
        if (result.changes > 0) added++
        else if (assetId) fillId.run(assetId, order.orderNo)
      }

      // 不足 PAGE_SIZE 说明已到最后一页
      if (Number(json.data?.total) > 0 ? totalFetched >= Number(json.data?.total) : list.length < PAGE_SIZE)
        break

      page++
      await new Promise((r) => setTimeout(r, 500))
    }

    const total = (db.prepare('SELECT COUNT(*) as c FROM buy_orders').get() as { c: number }).c
    return NextResponse.json({ ok: true, added, pages: page, totalFetched, totalInDb: total })
  } catch (e) {
    console.error('[buy-orders/sync]', e)
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}
