import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { allowed, createSession, sessionCookie } from './access'
import { quote, receipt, currentSettings } from './pricing'
import { pairTrades } from './costs'
import { getDb } from './db'
import { sync } from './sync'
import { beijing } from './money'
import { market } from './market'
import { decompressResponse } from './platform'
import * as records from '@/app/api/records/route'
import * as stats from '@/app/api/stats/route'
import * as price from '@/app/api/commodity/one-click-set-lease-price/route'
import * as watch from '@/app/api/watchlist/route'
import * as auth from '@/app/api/auth-config/route'
import * as inventory from '@/app/api/commodity/inventory/route'
import * as assets from '@/app/api/assets/route'
import * as manual from '@/app/api/merchant-total/manual-sell-orders/route'

function request(body?: object, query = '') {
  return new NextRequest('http://localhost/' + query, {
    method: body ? 'POST' : 'GET',
    headers: { cookie: adminCookie },
    body: body ? JSON.stringify(body) : undefined,
  })
}
const db = getDb()
const adminCookie = sessionCookie + '=' + createSession(false).token
test('管理员与定时任务权限隔离，凭证只写不回显', async () => {
  process.env.RENT_TASK_SECRET = 'test-task'
  const task = new Headers({ authorization: 'Bearer test-task' })
  assert.equal(allowed(task), false)
  assert.equal(allowed(task, true), true)
  assert.equal((await auth.GET(new Request('http://localhost'))).status, 401)
  assert.equal((await auth.POST(request({ token: 'secret', cookie: 'another' }))).status, 200)
  const status = await (await auth.GET(request())).json()
  assert.equal(status.hasToken, true)
  assert.equal('token' in status || 'cookie' in status, false)
})
test('两档日租按分比较，防止零价、异常值和过大变幅', () => {
  for (const [n, expected] of [
    [0.23, '0.19'],
    [0.24, '0.22'],
    [0.25, '0.23'],
  ])
    assert.equal(quote(0.2, n, 0.2), expected)
  for (const a of [
    [0.01, 0.02, 0.01],
    ['--', 0.12, 0.1],
    [0.12, 0.08, 0.1],
    [0.1, 0.8, 0.1],
    [0.1, 0.13, 0.4],
  ])
    assert.throws(() => quote(a[0], a[1], a[2]))
  assert.throws(() => currentSettings({ id: 'a' }))
  assert.equal(receipt([], 'a'), 'unknown')
  assert.equal(receipt([{ CommodityId: 'a', Success: false }], 'a'), 'failed')
})
test('长订单号原样保留，文本中的数字不受影响', async () => {
  const value = await decompressResponse(
    new Response('{"orderNo":1234567890123456789,"label":"id:1234567890123456789"}'),
  )
  assert.deepEqual(value, { orderNo: '1234567890123456789', label: 'id:1234567890123456789' })
})
test('重复商品只改一次，必须预览并保留原设置，回执逐件确认', async () => {
  const config = {
    CommodityId: 'T',
    LeaseUnitPrice: '0.20',
    LeaseDeposit: 600,
    NomarlChargePercent: 1,
    VipChargePercent: 1,
    OriginCompensationType: 7,
    PrivateLeaseCommodity: 0,
    OpenLeaseActivity: 1,
    CompensationType: 7,
    Remark: 'keep',
    UseDepositSafeguard: 1,
    SupportZeroCD: 1,
    OpenUltraLongLease: 0,
    ZeroCDConfig: { PricingType: 1 },
    VipSwitchStatus: 1,
    IsCanLease: true,
    LeaseMaxDays: 9,
    IsCanSold: true,
    LongLeaseDays: 21,
  }
  let writes = 0
  global.fetch = async (url, options) => {
    const path = String(url)
    const json = (data: object) => Response.json({ code: 0, data })
    if (options?.method === 'PUT') {
      writes++
      assert.deepEqual(JSON.parse(String(options.body)).Commoditys, [{ ...config, LeaseUnitPrice: '0.22' }])
      return json({ Commoditys: [{ CommodityId: 'T', Success: true }] })
    }
    if (path.endsWith('init/info')) return json({ CommodityList: [config] })
    if (path.endsWith('/list/lease'))
      return json({ CommodityList: [{ LeaseUnitPrice: 0.2 }, { LeaseUnitPrice: 0.24 }] })
    return json({ commodityInfoList: [{ id: 'T', templateId: 1, commodityHashName: 'test' }] })
  }
  const preview = await (await price.POST(request({}))).json()
  assert.equal(writes, 0)
  assert.equal(preview.items.length, 1)
  const submit = () => price.POST(request({ ...preview, action: 'confirm' }))
  assert.equal((await submit()).status, 200)
  assert.equal((await submit()).status, 409)
  assert.equal(writes, 1)
})
test('成本只使用卖出前的唯一买单，不能复用或匹配零磨损', () => {
  const t = (time: number, wear = '.13') => ({
    name: wear === '0' ? '无涂装' : '测试',
    order_no: String(time) + '-' + wear,
    time,
    amount: 1000,
    wear,
  })
  const matches = pairTrades([t(2), t(4), t(5), t(7, '0')], [t(1), t(3), t(6), t(1, '0')])
  assert.equal(matches.get('2-.13')?.time, 1)
  assert.equal(matches.get('4-.13')?.time, 3)
  assert.equal(matches.size, 2)
  assert.equal(pairTrades([t(5)], [t(1), t(3)]).size, 0)
})
test('未售资产无出售日期，卖出日期不能早于购买', async () => {
  const row = { item_name: '森林', buy_time: '2026-06-10', buy_price: 700, wear_value: 0.13 }
  assert.equal((await assets.POST(request(row))).status, 200)
  assert.equal((await (await assets.GET(request())).json()).assets[0].sell_time, null)
  assert.equal((await assets.POST(request({ ...row, sell_price: 800, sell_time: '2026-05-01' }))).status, 400)
})
test('手工交易缺失成本和已知零成本分开', async () => {
  const row = { commodityName: '测试', sellPriceFen: 10000, finishTime: Date.now() }
  await manual.POST(request(row))
  await manual.POST(request({ ...row, buyPriceFen: 0 }))
  assert.deepEqual(db.prepare('SELECT cost_known FROM sell_manual_orders ORDER BY id').pluck().all(), [0, 1])
})
test('仅编辑关注价格保留租金、hash，禁止沿用旧模板换名', async () => {
  const row = { item_name: '手套', watch_price: 12, template_id: 2 }
  const { id } = await (await watch.POST(request({ ...row, watch_rent: 12, hash_name: 'abc' }))).json()
  assert.equal((await watch.PUT(request({ ...row, id, watch_price: 20 }))).status, 200)
  assert.equal((await watch.PUT(request({ ...row, id, item_name: '刀' }))).status, 400)
  assert.deepEqual(db.prepare('SELECT watch_price,watch_rent,hash_name FROM watchlist').get(), {
    watch_price: 20,
    watch_rent: 12,
    hash_name: 'abc',
  })
})
test('自然日界限、排除未来交易、六位磨损检索', async () => {
  const add = db.prepare(
    'INSERT INTO records(msg_time,item_name,order_no,wear_value,income,actual_income,order_status) VALUES(?,?,?,?,?,?,?)',
  )
  for (const day of [-30, -29, 0, 1])
    add.run(beijing(Date.now() + day * 86400000), '测试', String(day), 0.149774193, 10, 8, '完成')
  const data = await (await stats.GET(request())).json()
  assert.equal(data.recent_30d_actual, 16)
  assert.equal(
    data.trend.slice(-30).reduce((s: number, r: { actual_income: number }) => s + r.actual_income, 0),
    16,
  )
  const result = await (
    await records.GET(request(undefined, '?wearValueMin=0.149774&wearValueMax=0.149774'))
  ).json()
  assert.equal(result.total, 4)
})
test('跨页同步、失败不推进、补同步保留时间、编辑保留类型、忽略可恢复', async () => {
  const pages: number[] = []
  let broken = true
  global.fetch = async (url, options) => {
    const { pageIndex, orderId } = JSON.parse(String(options?.body))
    if (String(url).includes('messageList')) {
      pages.push(pageIndex)
      const datas = Array.from({ length: pageIndex === 1 ? 500 : 1 }, (_, i) => ({
        orderNo: pageIndex + '-' + i,
        title: i === 0 ? '自动确认归还成功' : '其他',
        createTime: '2026-03-02 12:00:00',
      }))
      return Response.json({ code: 0, data: { count: 501, datas } })
    }
    if (broken && orderId === '2-0') return Response.json({ code: 999 })
    return Response.json({
      code: 0,
      data: {
        orderDetail: {
          orderNo: orderId,
          productDetail: { commodityName: '测试', abrade: '.13' },
          orderStatusName: '完成',
        },
        leaseAmountInfo: { firstLeaseAmount: 1250 },
      },
    })
  }
  assert.equal((await sync()).status, 502)
  assert.deepEqual(pages, [1, 2])
  assert.equal(db.prepare("SELECT * FROM meta WHERE key='last_sync'").get(), undefined)
  broken = false
  assert.equal((await sync()).status, 200)
  await sync('2-0')
  const read = () =>
    db.prepare("SELECT * FROM records WHERE order_no='2-0'").get() as {
      id: number
      msg_time: string
      msg_type: string
    }
  const { id } = read()
  assert.equal(read().msg_time, '2026-03-02 12:00:00')
  await records.PUT(request({ id, item_name: '人工修正' }))
  assert.equal(read().msg_type, '自动确认归还成功')
  await records.DELETE(request(undefined, '?id=' + id))
  await sync('2-0')
  assert.equal(read(), undefined)
  await records.POST(request({ restore: '2-0' }))
  assert.equal(read().msg_type, '自动确认归还成功')
})
test('库存翻页，重复模板行情合并', async () => {
  let hits = 0
  global.fetch = async (_, init) => {
    const { pageIndex } = JSON.parse(String(init?.body))
    hits++
    return Response.json({
      code: 0,
      data: {
        itemsInfos: [{ commodityName: 'a', templateId: pageIndex, assetMergeCount: 1, marketPrice: 200 }],
        totalPages: 2,
        totalCount: 2,
        responseList: [{ purchasePrice: 10 }],
      },
    })
  }
  assert.equal((await (await inventory.GET(request())).json()).items.length, 2)
  assert.deepEqual(await Promise.all([market(123, 'bid'), market(123, 'bid')]), [10, 10])
  assert.equal(hits, 3)
})

test('未确认的回执只有管理员核对后才能解除保护', async () => {
  db.prepare('INSERT INTO pricing_log VALUES(?,?,?,?,?)').run('pending-test', 'batch', 'unknown', '0.34', 101)
  const req = request({ id: 'pending-test', updated: 101, checked: true })
  const data = await (await price.GET(req)).json()
  assert.equal(data.rows.length, 1)
  assert.equal((await price.PATCH(req)).status, 200)
  assert.equal((await price.GET(request())).status, 200)
  assert.equal((await price.PATCH(request({ id: 'pending-test', updated: 101, checked: true }))).status, 409)
})
test('唯一资产 ID 匹配零磨损，冲突外观需要人工核对', async () => {
  const { calculateHeldRent } = await import('./held-rent')
  const date = '2026-07-01 08:00:00'
  const row = {
    item_name: '同款 (略有磨损)',
    wear_value: 0,
    actual_income: 10,
    msg_time: date,
    asset_id: 'first',
  }
  const sold = { name: row.item_name, wear: 0, time: date, asset_id: 'second' }
  const result = calculateHeldRent([row, { ...row, asset_id: 'second' }], [sold])
  assert.deepEqual(result.balance, { held: 10, pending: 0, sold: 10 })
  const wrong = {
    id: 3,
    item_name: '同款 (久经沙场)',
    wear_value: 0.13,
    buy_price: 10,
    buy_time: '2026-05-01',
    sell_time: '2026-08-01',
    sell_price: 11,
  }
  const conflict = calculateHeldRent([{ ...row, wear_value: 0.13 }], [], [wrong])
  assert.equal(conflict.balance.pending, 10)
  assert.equal(conflict.assets[0].needs_review, true)
})

test('合并库存仅分摊在手租金，金额与百分比同源', async () => {
  const { inventoryProfit } = await import('./inventory')
  const item = { assetBuyPrice: 1000, assetMergeCount: 2 }
  const rent = { total: 50, excluded: 45.04 }
  assert.equal(inventoryProfit(item, 1060, rent, false)?.value, 74.4)
  assert.equal(inventoryProfit(item, 1060, rent, true)?.value.toFixed(2), '7.44')
  assert.equal(inventoryProfit(item, 1060, null, false), null)
  assert.equal(inventoryProfit(item, null, rent, false), null)
})
test('实际成交费用优先，未填成本不当零成本', async () => {
  const { payout, manualProfit } = await import('./trades')
  const sell = {
    key: 'a',
    isManual: false,
    commodityName: 'a',
    exteriorName: '',
    abrade: null,
    iconUrl: '',
    sellAmountFen: 100000,
    finishOrderTime: 1,
    buyerUserName: '',
  }
  assert.equal(payout({ ...sell, fee: 1800 }), 982)
  assert.equal(payout(sell), 990)
  const manual = {
    id: 1,
    commodity_name: 'a',
    abrade: '',
    exterior_name: '',
    sell_price_fen: 100000,
    buy_price_fen: 0,
    cost_known: 0,
    finish_time: 1,
    created_at: '',
  }
  assert.equal(manualProfit(manual), null)
  assert.equal(manualProfit({ ...manual, cost_known: 1 }), 990)
})
test('定时任务默认预览且不能读取凭证，全部异常拒绝提交', async () => {
  process.env.RENT_TASK_SECRET = 'test-task'
  const task = () =>
    new Request('http://localhost', {
      method: 'POST',
      headers: { authorization: 'Bearer test-task' },
      body: '{"action":"confirm"}',
    })
  let writes = 0
  global.fetch = async (_, init) => {
    if (init?.method === 'PUT') writes++
    return Response.json({ code: 0, data: { commodityInfoList: [{ id: 'bad' }] } })
  }
  assert.equal((await price.POST(task())).status, 422)
  assert.equal(writes, 0)
  assert.equal((await auth.GET(task())).status, 401)
})

test('部分字段编辑保留类型，金额变化才重算到手', async () => {
  const created = await (
    await records.POST(
      request({
        order_no: 'manual-test',
        msg_type: '订单补录',
        msg_time: '2026-05-09 11:00:00',
        income: 20,
        item_name: '手工',
        actual_income: 15,
      }),
    )
  ).json()
  assert.equal(created.ok, true)
  const read = () => db.prepare('SELECT msg_type,actual_income FROM records WHERE id=?').get(created.id)
  await records.PUT(request({ id: created.id, item_name: '已核对' }))
  assert.deepEqual(read(), { msg_type: '订单补录', actual_income: 15 })
  await records.PUT(request({ id: created.id, income: 10 }))
  assert.deepEqual(read(), { msg_type: '订单补录', actual_income: 8 })
})
test('重复商品模板不一致时阻止整批改价', async () => {
  let calls = 0
  global.fetch = async () =>
    Response.json({
      code: 0,
      data: { commodityInfoList: [{ id: 'T', templateId: ++calls, commodityHashName: 'sample' }] },
    })
  const result = await price.POST(request({}))
  assert.equal(result.status, 422)
  assert.equal(calls, 2)
})
