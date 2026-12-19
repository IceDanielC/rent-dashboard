import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { getDb } from './db'
import { createSession, sessionCookie, sameOrigin } from './access'
import { market } from './market'
import { sync } from './sync'
import { pairTrades } from './costs'
import { itemKey } from './held-rent'
import { estimates } from './inventory'
import { platform } from './platform'
import { currentSettings } from './pricing'
import * as price from '@/app/api/commodity/one-click-set-lease-price/route'
import * as manual from '@/app/api/merchant-total/manual-price/route'
import * as manualSellPrice from '@/app/api/merchant-total/manual-sell-price/route'
import * as inventory from '@/app/api/commodity/inventory/route'
import * as records from '@/app/api/records/route'

const db = getDb()
const cookie = sessionCookie + '=' + createSession(false).token
const request = (body?: object, query = '') =>
  new NextRequest('http://localhost/' + query, {
    headers: { cookie },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  })
const response = (data: unknown, code = 0) => Response.json({ code, data })
test('新建资产不默认出售，保留五秒锁等待', () => {
  assert.equal(db.pragma('busy_timeout', { simple: true }), 5000)
  const row = db
    .prepare("SELECT dflt_value FROM pragma_table_info('assets') WHERE name='sell_time'")
    .pluck()
    .get()
  assert.equal(row, "''")
})
test('反代重写 Host 时仅允许明确配置的外部源', () => {
  const h = new Headers({
    origin: 'https://public.test',
    host: 'localhost:3001',
    'x-forwarded-host': 'public.test',
  })
  assert.equal(sameOrigin(h), false)
  process.env.DASHBOARD_ORIGIN = 'https://public.test'
  try {
    assert.equal(sameOrigin(h), true)
    h.set('origin', 'http://public.test')
    assert.equal(sameOrigin(h), false)
  } finally {
    delete process.env.DASHBOARD_ORIGIN
  }
})
test('缺失或空租赁趋势正常显示，无效类型仍报错', async () => {
  for (const [index, value] of Array.from([undefined, null, []].entries())) {
    global.fetch = async () => response({ tradeDataList: value })
    assert.equal(await market(400 + index, 'week'), null)
    assert.equal(await market(400 + index, 'month'), null)
  }
  global.fetch = async () => response({ tradeDataList: 'bad' })
  await assert.rejects(market(500, 'week'), /租金列表/)
})
test('行情遇到 429 自动退避重试，登录过期立即失败', async () => {
  let calls = 0
  global.fetch = async () => {
    calls++
    if (calls < 3) return new Response('Too Many Requests', { status: 429 })
    return response({ responseList: [{ purchasePrice: 12.5 }] })
  }
  assert.equal(await market(601, 'bid', { minGapMs: 0, retryBaseMs: 1 }), 12.5)
  assert.equal(calls, 3)

  calls = 0
  global.fetch = async () => {
    calls++
    return Response.json({ code: 84101 })
  }
  await assert.rejects(market(602, 'bid', { minGapMs: 0, retryBaseMs: 1 }), /有品登录已过期/)
  assert.equal(calls, 1)
})
test('历史错字不妨碍归属，精确买单不被较早的模糊卖单消耗', () => {
  assert.equal(itemKey('沙漠之鹰 ｜ 沙漠之狐（崭新出场）'), itemKey('沙漠之鹰 | 沙漠之狐 (崭新出厂)'))
  const row = (order_no: string, time: number, asset_id?: string) => ({
    order_no,
    time,
    asset_id,
    name: 'T',
    wear: '0.125',
    amount: 10000,
  })
  const matched = pairTrades([row('S1', 3), row('S2', 4, 'B')], [row('B1', 1, 'A'), row('B2', 2, 'B')])
  assert.equal(matched.get('S2')?.order_no, 'B2')
  assert.notEqual(matched.get('S1')?.order_no, 'B2')
})
test('已知零成本可保存，负成本拒绝', async () => {
  const req = (buyPrice: number) => manual.POST(request({ buyPrice, orderNo: 'manual' }))
  assert.equal((await req(-1)).status, 400)
  assert.equal((await req(0)).status, 200)
  assert.equal((await (await manual.GET(request())).json()).prices[0].buy_price, 0)
})
test('自定义出售价支持鉴权、覆盖、零价与清除', async () => {
  assert.equal((await manualSellPrice.GET(new Request('http://localhost'))).status, 401)
  assert.equal((await manualSellPrice.POST(request({ orderNo: 's-1', sellPrice: -1 }))).status, 400)
  assert.equal((await manualSellPrice.POST(request({ orderNo: '  ', sellPrice: 100 }))).status, 400)
  assert.equal((await manualSellPrice.POST(request({ orderNo: 's-1', sellPrice: 1200.5 }))).status, 200)
  assert.equal((await manualSellPrice.POST(request({ orderNo: 's-1', sellPrice: 0 }))).status, 200)
  const listed = await (await manualSellPrice.GET(request())).json()
  assert.deepEqual(listed.prices, [{ order_no: 's-1', sell_price: 0 }])
  const del = new NextRequest('http://localhost/', {
    method: 'DELETE',
    headers: { cookie },
    body: JSON.stringify({ orderNo: 's-1' }),
  })
  assert.equal((await manualSellPrice.DELETE(del)).status, 200)
  const after = await (await manualSellPrice.GET(request())).json()
  assert.deepEqual(after.prices, [])
})
test('库存占位值按缺失处理，回本和建议仅按同一批完整数据估算', async () => {
  const row = { assetMergeCount: 2, assetBuyPrice: '1,000.00', marketPrice: '￥980', commodityName: 'T' }
  global.fetch = async () =>
    response({
      itemsInfos: [
        { ...row, templateId: 1 },
        { ...row, templateId: 2, assetBuyPrice: '--' },
        { ...row, templateId: 3, marketPrice: '--' },
      ],
    })
  const result = await (await inventory.GET(request())).json()
  assert.equal(result.items[1].assetBuyPrice, null)
  assert.equal(result.items[2].marketPrice, null)
  const e = estimates(
    result.items,
    new Map([
      [1, 900],
      [2, 500],
      [3, 100],
    ]),
    new Map([
      [1, 0.5],
      [2, 0.1],
    ]),
    new Map(),
  )
  assert.equal(e.pieces, 2)
  assert.equal(e.spread, -200)
  assert.equal(e.daily, 0.8)
  assert.equal(e.suggested, 1)
})
test('未确认筛选包含空状态，完成记录被排除', async () => {
  for (const status of ['', '完成', '租赁中', '已完成', '客服仲裁'])
    db.prepare('INSERT INTO records(order_no,item_name,order_status,actual_income) VALUES(?,?,?,?)').run(
      's' + status,
      '筛选样例',
      status,
      2,
    )
  const result = await (await records.GET(request(undefined, '?keyword=筛选样例&orderStatus=未确认'))).json()
  assert.equal(result.total, 3)
  db.prepare("DELETE FROM records WHERE item_name='筛选样例'").run()
})
test('分批续传不中途推进成功游标，临时错误退避后成功', async () => {
  let pages = 0,
    firstAttempts = 0
  global.fetch = async (url, options) => {
    if (String(url).includes('messageList')) {
      pages++
      return response({
        count: 3,
        datas: [1, 2, 3].map((i) => ({
          orderNo: 'n' + i,
          title: '自动确认归还成功',
          createTime: '2026-03-01 00:00:00',
        })),
      })
    }
    const { orderId } = JSON.parse(String(options?.body))
    if (orderId === 'n1' && firstAttempts++ === 0) return new Response('busy', { status: 503 })
    return response({
      orderDetail: { orderNo: orderId, orderStatusName: '完成', productDetail: { commodityName: 'T' } },
      leaseAmountInfo: { firstLeaseAmount: 123 },
    })
  }
  const part = await sync(undefined, 1)
  assert.equal(part.status, 202)
  assert.equal(firstAttempts, 2)
  assert.equal(db.prepare("SELECT value FROM meta WHERE key='mail_cursor'").get(), undefined)
  assert.equal((await (await sync()).json()).added, 3)
  assert.equal(pages, 1)
  assert.ok(db.prepare("SELECT value FROM meta WHERE key='mail_cursor'").get())
  assert.equal(db.prepare("SELECT value FROM meta WHERE key='sync_progress'").get(), undefined)
})
test('9004001 仅兼容改价查询与初始化，空列表无提交', async () => {
  for (const [code, data] of [
    [0, { commodityInfoList: null }],
    [9004001, null],
    [9004001, {}],
  ] as const) {
    global.fetch = async () => response(data, code)
    assert.equal((await price.POST(request({}))).status, 200)
  }
  await assert.rejects(platform('/test', {}, 'PUT'), /9004001/)
  await assert.rejects(platform('/other', {}), /9004001/)
})
const config = {
  LeaseUnitPrice: '0.20',
  LeaseDeposit: 600,
  OriginCompensationType: 7,
  PrivateLeaseCommodity: 0,
  OpenLeaseActivity: 1,
  CompensationType: 7,
  Remark: null,
  UseDepositSafeguard: 1,
  SupportZeroCD: 0,
  OpenUltraLongLease: 0,
  VipSwitchStatus: 1,
  IsCanLease: true,
  LeaseMaxDays: 9,
  IsCanSold: true,
  LongLeaseDays: 21,
}
test('可选字段缺失不捏造默认值，启用零 CD 时仍要求原始配置', () => {
  assert.equal('Remark' in currentSettings(config), false)
  assert.throws(() => currentSettings({ ...config, SupportZeroCD: 1 }), /ZeroCD/)
  assert.throws(() => currentSettings({ ...config, LeaseDeposit: null }), /LeaseDeposit/)
})
test('单件异常、未确认和未选中商品分别隔离，回执缺失时只读回查', async () => {
  let written: string[] = []
  const names = ['valid', 'unselected', 'invalid', 'unknown', 'changed']
  global.fetch = async (url, options) => {
    const path = String(url)
    const body = JSON.parse(String(options?.body))
    if (options?.method === 'PUT') {
      written = body.Commoditys.map((i: { CommodityId: string }) => i.CommodityId)
      return response({})
    }
    if (path.endsWith('init/info'))
      return response({
        commodityInfoList: names.map((id) => ({
          ...config,
          commodityId: id,
          LeaseUnitPrice: written.includes(id) && id !== 'unknown' ? '0.22' : '0.20',
        })),
      })
    if (path.endsWith('/upload/init')) return response({}, 9004001)
    if (path.endsWith('/list/lease'))
      return response({
        CommodityList:
          body.templateId === 3
            ? [{ LeaseUnitPrice: 0.2 }]
            : [{ LeaseUnitPrice: 0.2 }, { LeaseUnitPrice: 0.24 }],
      })
    return response({
      commodityInfoList: names.map((id, i) => ({ id, templateId: i + 1, commodityHashName: id })),
    })
  }
  db.prepare('INSERT INTO pricing_log VALUES(?,?,?,?,?)').run('changed', 'prev', 'pending', '0.10', 1)
  const preview = await (await price.POST(request({}))).json()
  assert.equal(preview.items.length, 3)
  assert.equal(preview.errors.length, 2)
  const confirm = (ids: string[]) =>
    price.POST(request({ action: 'confirm', batch: preview.batch, expires: preview.expires, ids }))
  assert.equal((await confirm(['other'])).status, 409)
  assert.equal((await confirm([])).status, 409)
  const result = await (await confirm(['valid', 'unknown'])).json()
  assert.deepEqual(written, ['valid', 'unknown'])
  assert.deepEqual(
    result.items.map((i: { state: string }) => i.state),
    ['confirmed', 'unknown'],
  )
  assert.equal((await confirm(['valid'])).status, 409)
  const pending = await (await price.GET(request())).json()
  assert.deepEqual(pending.rows.map((r: { id: string }) => r.id).sort(), ['changed', 'unknown'])
})

test('长转租链分段继续，前段只读一次，循环跨批次也能停止', async () => {
  const calls: string[] = []
  global.fetch = async (_, options) => {
    const { orderId } = JSON.parse(String(options?.body))
    calls.push(orderId)
    const next: Record<string, string> = { root: 'leaf', loop: 'tail', tail: 'loop' }
    return response({
      orderDetail: {
        orderNo: orderId,
        subletOriginOrderId: next[orderId],
        orderStatusName: '完成',
        productDetail: { commodityName: '补录' },
      },
      leaseInfo: { expireTimeDesc: '2026.06.01 12:00:00' },
      leaseAmountInfo: { firstLeaseAmount: 500 },
    })
  }
  assert.equal((await sync('root', 1)).status, 202)
  assert.equal((await (await sync('root', 1)).json()).added, 2)
  assert.deepEqual(calls, ['root', 'leaf'])
  assert.equal((await sync('loop', 1)).status, 202)
  assert.equal((await sync('loop', 1)).status, 502)
})
