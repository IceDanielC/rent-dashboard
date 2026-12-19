import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calculateHeldRent, getHeldRent } from './held-rent'
import { fetchSales, fetchSellPage, normalizeAssetId, refreshSales, TRADE_PAGE_SIZE } from './sell-orders'
import { getDb } from './db'

const name = '裹手（★） | 森林色调 (略有磨损)'
const time = '2026-07-01 12:00:00'
const sold = { name, wear: '0.1497741937637329000', time }
function rent(wear: number, income: number, date = '2026-06-24 02:29:20') {
  return { item_name: name, wear_value: wear, msg_time: date, actual_income: income }
}

test('同款多件只排除售出的那件，兼容 CSV 与订单精度，不重复扣除', () => {
  const rows = [rent(0.149774, 9.02), rent(0.1497741937637329, 36.02), rent(0.13, 8), rent(0.14, 12)]
  const { totals, excluded, counts } = calculateHeldRent(rows, [sold, sold])
  assert.equal(totals[name], 20)
  assert.equal(excluded[name], 45.04)
  assert.equal(counts[name], 2)
})

test('卖出再买回同一件，只算最后一次出售后的租金', () => {
  const rows = [rent(0.149774, 5, time), rent(0.149774, 3, '2026-07-02 00:00:00')]
  const { totals } = calculateHeldRent(rows, [sold, { ...sold, time: '2026-06-30 00:00:00' }])
  assert.equal(totals[name], 3)
})

test('其他款式的相同磨损不影响租金，手填全角名称可匹配', () => {
  const rows = [rent(0.149774, 5)]
  assert.equal(calculateHeldRent(rows, [{ ...sold, name: '裹手 | 蟒蛇' }]).totals[name], 5)
  const manual = { ...sold, name: '裹手｜森林色调（略有磨损）' }
  assert.equal(calculateHeldRent(rows, [manual]).totals[name], 0)
})

test('缺磨损时不猜测归属，未涉及出售的租金仍可显示', () => {
  assert.equal(calculateHeldRent([rent(0, 5)], [sold]).totals[name], null)
  assert.equal(calculateHeldRent([rent(0.13, 5)], [{ ...sold, wear: null }]).totals[name], null)
  assert.equal(calculateHeldRent([rent(0, 5)], []).totals[name], 5)
})

test('悠悠有品出售跨页，按北京时间判断临界点', async () => {
  const original = globalThis.fetch
  const order = {
    finishOrderTime: Date.parse('2026-07-01T04:00:00Z'),
    productDetail: { commodityName: name, abrade: sold.wear },
  }
  const db = getDb()
  db.prepare('INSERT INTO records(item_name,wear_value,actual_income,msg_time) VALUES(?,?,?,?)').run(
    name,
    0.149774,
    5,
    time,
  )
  try {
    globalThis.fetch = async (_, init) => {
      const { pageIndex } = JSON.parse(String(init?.body))
      const orderList =
        pageIndex === 1
          ? [{ ...order, orderNo: 'a', productDetail: { ...order.productDetail, abrade: '0.13' } }]
          : [{ ...order, orderNo: 'b' }]
      return Response.json({ code: 0, data: { total: 2, orderList } })
    }
    const { totals } = await getHeldRent(db, [name], new AbortController().signal)
    assert.equal(totals[name], 0)
  } finally {
    globalThis.fetch = original
  }
})

test('出售查询失败时不能退回全量历史租金', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => Response.json({ code: 84101 })
    await assert.rejects(fetchSales(new AbortController().signal), /出售订单查询失败/)
  } finally {
    globalThis.fetch = original
  }
})

test('同款六位碰撞不丢掉另一件，CSV 歧义进入待核对', () => {
  const a = rent(0.12000013, 55),
    b = rent(0.12000025, 70)
  const sale = { name, time, wear: 0.12000013 }
  const result = calculateHeldRent([a, b], [sale])
  assert.equal(result.totals[name], 70)
  assert.equal(result.excluded[name], 55)
  const all = calculateHeldRent([a, b, rent(0.12, 10)], [sale])
  assert.deepEqual(all.balance, { held: 70, sold: 55, pending: 10 })
  assert.equal(all.totals[name], null)
})
test('资产仅分配给单一持有时间段，零磨损不跨款', () => {
  const asset = {
    id: 1,
    buy_time: '2026-06-01',
    sell_time: '2026-06-30',
    sell_price: 800,
    buy_price: 700,
    wear_value: 0.13,
    item_name: name,
  }
  const rows = [rent(0.13, 2, '2026-05-01'), rent(0.13, 5), rent(0.13, 3, '2026-07-01')]
  assert.equal(calculateHeldRent(rows, [], [asset]).assets[0].rent_income, 5)
  const zero = calculateHeldRent(
    [rent(0, 20), { ...rent(0, 80), item_name: '熊刀' }],
    [{ name, time, wear: 0 }],
  )
  assert.equal(zero.totals['熊刀'], 80)
  assert.equal(zero.balance.pending, 20)
})

test('出售分页限制为 20、兼容 total=null 与 assertId、遇到 429 退避重试', async () => {
  const original = globalThis.fetch
  const requestedPageSizes: number[] = []
  let attempts = 0
  const baseOrder = (i: number) => ({
    orderNo: `sale-${i}`,
    finishOrderTime: Date.parse('2026-07-01T04:00:00Z'),
    productDetail: { commodityName: name, abrade: '0.13', assertId: `real-${i}` },
  })
  try {
    globalThis.fetch = async (_, init) => {
      const { pageIndex, pageSize } = JSON.parse(String(init?.body))
      requestedPageSizes.push(pageSize)
      attempts++
      if (attempts === 2) return new Response('Too Many Requests', { status: 429 })
      const orderList =
        pageIndex === 1 ? Array.from({ length: TRADE_PAGE_SIZE }, (_, i) => baseOrder(i)) : [baseOrder(99)]
      return Response.json({ code: 0, data: { total: null, orderList } })
    }
    const rows = await fetchSales(new AbortController().signal, undefined, { delayMs: 0, retryBaseMs: 1 })
    assert.equal(rows.length, TRADE_PAGE_SIZE + 1)
    assert.deepEqual(new Set(requestedPageSizes), new Set([20]))
    assert.equal(attempts, 3)

    // 确认 oversized pageSize 会被钳制到 20，且 code=0 + orderList=null 报错清晰
    let seenSize = 0
    globalThis.fetch = async (_, init) => {
      seenSize = JSON.parse(String(init?.body)).pageSize
      return Response.json({ code: 0, data: { total: null, orderList: null } })
    }
    await assert.rejects(fetchSellPage(1, 100), /出售订单列表异常（pageSize=20）/)
    assert.equal(seenSize, 20)

    // 确认 assertId 正确入库到 platform_sales.asset_id
    assert.equal(normalizeAssetId({ assertId: 'abc' }), 'abc')
    assert.equal(normalizeAssetId({ assetId: 'primary', assertId: 'fallback' }), 'primary')
    const db = getDb()
    globalThis.fetch = async () => Response.json({ code: 0, data: { total: null, orderList: [baseOrder(7)] } })
    await refreshSales(db, new AbortController().signal)
    const saved = db.prepare("SELECT asset_id FROM platform_sales WHERE order_no='sale-7'").get() as {
      asset_id: string | null
    }
    assert.equal(saved.asset_id, 'real-7')
  } finally {
    globalThis.fetch = original
  }
})
