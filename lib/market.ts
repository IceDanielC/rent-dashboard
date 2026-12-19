import { platform, PlatformError } from './platform'
type Metric = 'bid' | 'month' | 'week'
const cache = new Map<string, { value: Promise<number | null>; expires: number }>()
let active = 0
let nextStartAt = 0
const waiting: (() => void)[] = []
async function limited(fn: () => Promise<number | null>, minGapMs: number) {
  if (active >= 3) await new Promise<void>((r) => waiting.push(r))
  else active++
  try {
    if (minGapMs > 0) {
      const scheduled = Math.max(Date.now(), nextStartAt)
      nextStartAt = scheduled + minGapMs
      const delay = scheduled - Date.now()
      if (delay > 0) await new Promise((r) => setTimeout(r, delay))
    }
    return await fn()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}
async function read(id: number, metric: Metric) {
  if (metric === 'bid') {
    const data = await platform<{ responseList: { purchasePrice: number }[] }>(
      '/api/youpin/bff/trade/purchase/order/getTemplatePurchaseOrderPageList',
      {
        templateId: id,
        typeId: '-1',
        pageIndex: 1,
        pageSize: 50,
        showMaxPriceFlag: false,
        maxAbrade: '1',
        minAbrade: '0',
      },
    )
    if (data.responseList === null) return null
    if (!Array.isArray(data.responseList)) throw new Error('求购列表缺失')
    if (!data.responseList.length) return null
    const price = Number(data.responseList[0].purchasePrice)
    if (!Number.isFinite(price) || price <= 0) throw new Error('求购价异常')
    return price
  }
  const data = await platform<{ tradeDataList?: { price: string }[] | null }>(
    '/api/youpin/price/trend/data',
    {
      day: metric === 'week' ? 7 : 30,
      orderType: 2,
      templateId: id,
    },
  )
  if (data.tradeDataList == null) return null
  if (!Array.isArray(data.tradeDataList)) throw Error('租金列表异常')
  const prices = data.tradeDataList.map((r) =>
    r.price == null || String(r.price).trim() === '' ? NaN : Number(r.price),
  )
  if (prices.some((p) => !Number.isFinite(p) || p < 0)) throw new Error('租金报价异常')
  return prices.length ? Number((prices.reduce((a, b) => a + b, 0) / prices.length).toFixed(2)) : null
}
async function readWithRetry(
  id: number,
  metric: Metric,
  minGapMs: number,
  retryBaseMs: number,
  maxRetries: number,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await limited(() => read(id, metric), minGapMs)
    } catch (e) {
      if (!(e instanceof PlatformError) || !e.retryable || attempt >= maxRetries) throw e
      const backoff = retryBaseMs * (attempt + 1)
      if (retryBaseMs > 0) {
        nextStartAt = Math.max(nextStartAt, Date.now() + backoff)
        await new Promise((r) => setTimeout(r, backoff))
      }
    }
  }
}
export function market(
  id: number,
  metric: Metric,
  options: { minGapMs?: number; retryBaseMs?: number; maxRetries?: number } = {},
) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('无效模板')
  const key = id + ':' + metric
  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) return cached.value
  const value = readWithRetry(
    id,
    metric,
    options.minGapMs ?? 200,
    options.retryBaseMs ?? 1500,
    options.maxRetries ?? 2,
  ).catch((e) => {
    cache.delete(key)
    throw e
  })
  cache.set(key, { value, expires: Date.now() + (metric === 'bid' ? 20000 : 180000) })
  if (cache.size > 3000) cache.delete(cache.keys().next().value!)
  return value
}
