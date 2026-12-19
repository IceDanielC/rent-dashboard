import { numericQuote } from '@/lib/inventory'
import { allowed, denied } from '@/lib/access'
import { platform } from '@/lib/platform'
export const dynamic = 'force-dynamic'
interface Item {
  templateId: number
  commodityName: string
  assetBuyPrice: string
  assetMergeCount: number
  marketPrice: string
  iconUrl: string
  profitAndLossPrice: string
  profitAndLossRange: string
}
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  try {
    const rows: Item[] = []
    let pages = 1,
      total = 0,
      buyPriceTotal = 0
    for (let pageIndex = 1; pageIndex <= pages; pageIndex++) {
      const result = await platform<{
        itemsInfos: Item[]
        totalPages?: number
        totalCount?: string
        buyPriceTotal?: string
      }>(
        '/api/youpin/commodity-agg/inventory/trend/data',
        { pageIndex, pageSize: 500, queryType: 1, forceRefresh: pageIndex === 1 },
        'POST',
        req.signal,
      )
      if (!Array.isArray(result.itemsInfos)) throw new Error('库存明细缺失')
      if (pageIndex === 1) {
        pages = Number(result.totalPages) || 1
        if (!Number.isSafeInteger(pages) || pages < 1) throw new Error('库存页数异常')
        total = Number(result.totalCount) || 0
        buyPriceTotal = numericQuote(result.buyPriceTotal, true) ?? 0
      }
      if (pages > 1 && !result.itemsInfos.length) throw new Error('库存分页不完整')
      rows.push(...result.itemsInfos)
    }
    const items = rows.map((r) => ({
      templateId: Number(r.templateId),
      commodityName: r.commodityName,
      assetBuyPrice: numericQuote(r.assetBuyPrice, true),
      assetMergeCount: Number(r.assetMergeCount),
      marketPrice: numericQuote(r.marketPrice, true),
      iconUrl: r.iconUrl ?? '',
      profitAndLossPrice: numericQuote(r.profitAndLossPrice),
      profitAndLossRange: numericQuote(r.profitAndLossRange),
    }))
    if (
      items.some(
        (i) =>
          !i.commodityName ||
          !Number.isSafeInteger(i.templateId) ||
          i.templateId <= 0 ||
          !Number.isSafeInteger(i.assetMergeCount) ||
          !(i.assetMergeCount > 0),
      ) ||
      new Set(items.map((i) => i.templateId)).size !== items.length ||
      (total && total !== items.length && total !== items.reduce((s, i) => s + i.assetMergeCount, 0))
    )
      throw new Error('库存数量或明细异常，请重新拉取')
    return Response.json({
      ok: true,
      items,
      totalCount: items.length,
      buyPriceTotal:
        buyPriceTotal || items.reduce((s, i) => s + (i.assetBuyPrice ?? 0) * i.assetMergeCount, 0),
      profitAndLossTotal: items.some((i) => i.profitAndLossPrice == null)
        ? null
        : items.reduce((s, i) => s + (i.profitAndLossPrice ?? 0) * i.assetMergeCount, 0),
    })
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 502 })
  }
}
