'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Typography, Button, Spin, Space, Tooltip, Modal, Input } from 'antd'

import { ReloadOutlined, ArrowLeftOutlined } from '@ant-design/icons'
import { Metrics, Money, Entry, useMobile } from '@/components/Dashboard'
import PriceMonitor from '@/components/PriceMonitor'
import { useMarket } from '@/components/useMarket'
import { RENT_DAYS } from '@/lib/money'
import { ProTable } from '@ant-design/pro-components'
import { type CommodityItem, type HeldRent, estimates, inventoryProfit } from '@/lib/inventory'
import { inventoryColumns } from '@/components/InventoryColumns'
import Link from 'next/link'

interface InventoryResp {
  ok: boolean
  items: CommodityItem[]
  buyPriceTotal: number
  totalCount: number
  profitAndLossTotal: number | null
  error?: string
}

export default function TotalCommodityPage() {
  const [items, setItems] = useState<CommodityItem[]>([])
  const [buyPriceTotal, setBuyPriceTotal] = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const { purchasePrices, avgRents, avgRents7, loading, loadMarket, failures, retry } = useMarket()
  const mobile = useMobile()
  const [inventoryError, setInventoryError] = useState('')
  const [rentError, setRentError] = useState('')
  const [snapshot, setSnapshot] = useState('')
  const [search, setSearch] = useState('')
  const [rentTotals, setRentTotals] = useState<Map<number, HeldRent | null> | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const [modal, modalContextHolder] = Modal.useModal()
  const loadInventory = useCallback(async () => {
    // 取消上一轮所有请求
    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller
    const signal = controller.signal

    setInventoryLoading(true)
    setInventoryError('')
    try {
      const res = await fetch('/api/commodity/inventory', { signal })
      const data: InventoryResp = await res.json()
      if (signal.aborted) return
      if (!data.ok) throw Error(data.error || '库存加载失败')
      setSnapshot(new Date().toLocaleString())
      setRentTotals(null)
      setRentError('')
      void loadMarket(data.items.map((i) => ({ id: i.templateId, template: i.templateId })))
      setItems(data.items)
      setBuyPriceTotal(data.buyPriceTotal)
      setTotalCount(data.totalCount)

      // 核对出售记录和加载求购价并行，避免分页查询阻塞整个表格。
      void fetch('/api/records/rent-total', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ names: data.items.map((item) => item.commodityName) }),
        signal,
      })
        .then(async (res) => {
          const rent = await res.json().catch(() => null)
          if (!res.ok || !rent?.ok) throw new Error(rent?.error || `HTTP ${res.status}`)
          return rent
        })
        .then((rent) => {
          if (signal.aborted) return
          const totals = new Map<number, HeldRent | null>()
          for (const item of data.items) {
            const name = item.commodityName
            const uncertain = rent.totals[name] === null || rent.counts[name] > item.assetMergeCount
            totals.set(
              item.templateId,
              uncertain
                ? null
                : {
                    total: rent.totals[name] ?? 0,
                    excluded: rent.excluded[name] ?? 0,
                    soldAt: rent.latest?.[name],
                  },
            )
          }
          setRentTotals(totals)
        })
        .catch((e) => {
          if (!signal.aborted) {
            setRentError((e as Error)?.message || '')
            setRentTotals(new Map())
          }
        })
    } catch (e) {
      if (!signal.aborted) {
        setRentTotals((prev) => prev ?? new Map())
        setInventoryError((e as Error).message)
      }
    } finally {
      if (!signal.aborted) setInventoryLoading(false)
    }
  }, [loadMarket])

  useEffect(() => {
    loadInventory()
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [loadInventory])

  // 标红饰品（市场价 < 求购价）优先排到前面，随求购价加载实时更新
  const sortedItems = items
    .filter((i) => i.commodityName.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => {
      const pa = purchasePrices.get(a.templateId)
      const pb = purchasePrices.get(b.templateId)
      const aRed = typeof pa === 'number' && a.marketPrice != null && a.marketPrice < pa
      const bRed = typeof pb === 'number' && b.marketPrice != null && b.marketPrice < pb
      if (aRed && !bRed) return -1
      if (!aRed && bRed) return 1
      return 0
    })

  // 实时计算汇总
  const totalMarketPrice = items.reduce(
    (sum, item) => sum + (item.marketPrice ?? 0) * item.assetMergeCount,
    0,
  )
  const totalPurchasePrice = items.reduce((sum, item) => {
    const p = purchasePrices.get(item.templateId)
    if (typeof p === 'number') return sum + p * item.assetMergeCount
    return sum
  }, 0)
  const purchaseLoadedCount = Array.from(purchasePrices.values()).filter(
    (v) => v !== 'loading' && v !== null,
  ).length
  const purchaseAllLoaded = purchasePrices.size > 0 && purchaseLoadedCount === purchasePrices.size

  const marketCount = items.filter((i) => i.marketPrice != null).length
  const costCount = items.filter((i) => i.assetBuyPrice != null).length
  const marketPnl = items.filter((i) => i.profitAndLossPrice != null)
  const totalProfit = marketPnl.length
    ? marketPnl.reduce((s, i) => s + (i.profitAndLossPrice ?? 0) * i.assetMergeCount, 0)
    : null
  const spreads = items.flatMap((i) => {
    const p = purchasePrices.get(i.templateId)
    return typeof p === 'number' && i.assetBuyPrice ? [(p - i.assetBuyPrice) * i.assetMergeCount] : []
  })
  const totalAbsoluteProfit = spreads.length ? spreads.reduce((s, v) => s + v, 0) : null
  const estimate = estimates(items, purchasePrices, avgRents7, avgRents)
  const coverage =
    '参与估算 ' +
    estimate.types +
    ' / ' +
    totalCount +
    ' 种（' +
    estimate.pieces +
    ' 件），仅计有成本、求购价和均租的饰品。'
  const missingCost = costCount < items.length
  const compositeProfit = (item: CommodityItem, percent: boolean) =>
    inventoryProfit(item, purchasePrices.get(item.templateId), rentTotals?.get(item.templateId), percent)
  const columns = inventoryColumns({
    purchasePrices,
    avgRents,
    avgRents7,
    rentTotals,
    showDetails: (item) =>
      modal.info({ title: item.commodityName, content: breakdown(item), okText: '关闭' }),
  })
  const known = items.filter((i) => compositeProfit(i, false))
  const covered = known.reduce((n, i) => n + i.assetMergeCount, 0)
  const count = items.reduce((n, i) => n + i.assetMergeCount, 0)
  const composite = known.reduce((v, i) => v + compositeProfit(i, false)!.value * i.assetMergeCount, 0)
  const show = (v: number) => (snapshot ? '¥' + v.toFixed(2) : '—')
  function breakdown(i: CommodityItem) {
    const r = compositeProfit(i, false)
    const rent = rentTotals?.get(i.templateId)
    const fmt = (n: unknown) =>
      typeof n === 'number' ? '¥' + n.toFixed(2) : n === 'loading' ? '加载中' : '暂无报价'
    return (
      <div>
        <div className="bar">
          按求购价卖出净得 <b>{r ? fmt(r.net) : '—'}</b>
        </div>
        <div className="bar">
          购入均价 <b>{i.assetBuyPrice ? fmt(i.assetBuyPrice) : '缺成本'}</b>
        </div>
        <div className="bar">
          在手租金合计 <b>{rent ? fmt(rent.total) : '待核对'}</b>
        </div>
        {rent && i.assetMergeCount > 1 && (
          <div className="bar">
            每件分摊 <b>{fmt(rent.total / i.assetMergeCount)}</b>
          </div>
        )}
        <div className="bar">
          已排除售出租金 <span>{rent ? fmt(rent.excluded) : '—'}</span>
        </div>
        {rent?.soldAt && <div className="hint">最近匹配出售 {rent.soldAt}</div>}
        <div className="hint">
          市场价 {fmt(i.marketPrice)} · 求购 {fmt(purchasePrices.get(i.templateId))}
          <br />7 日均租 {fmt(avgRents7.get(i.templateId))} · 30 日均租 {fmt(avgRents.get(i.templateId))}
        </div>
      </div>
    )
  }
  return (
    <div style={{ minHeight: '100vh', background: '#10161d', padding: 'clamp(12px, 3vw, 24px)' }}>
      {modalContextHolder}

      <div style={{ maxWidth: 1400, margin: '0 auto' }}>
        {/* 顶部标题栏 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 20,
          }}
        >
          <Space size={12} align="center">
            <Link href="/">
              <Button
                aria-label="返回租金首页"
                type="text"
                icon={<ArrowLeftOutlined />}
                size="small"
                style={{ color: '#a8b7c6' }}
              />
            </Link>
            <Typography.Title level={4} style={{ margin: 0, color: 'rgba(255,255,255,0.85)' }}>
              库存总览
            </Typography.Title>
          </Space>

          <Space size={8} align="center">
            <Button
              size="small"
              disabled={!items.length}
              onClick={() => {
                const monthly = estimate.daily * RENT_DAYS
                modal.info({
                  title: '回本周期估算',
                  content: (
                    <>
                      <p className="hint">{coverage}</p>
                      {!estimate.types ? (
                        '暂无足够数据'
                      ) : estimate.spread >= 0 ? (
                        '已核算部分的求购价差没有亏损。'
                      ) : monthly <= 0 ? (
                        '已核算部分的均租为零，无法估算。'
                      ) : (
                        <>
                          <p>
                            求购价差（未扣费） <Money value={estimate.spread} />
                          </p>
                          <p>
                            每月预计到手 ¥{monthly.toFixed(2)}，预计{' '}
                            <b>{(-estimate.spread / monthly).toFixed(1)} 个月</b> 回本。
                          </p>
                          <p className="hint">
                            取 7 日、30 日均租中的较低值，缺一项用另一项。每月出租 {RENT_DAYS} 天，租金按 80%
                            到手估算。
                          </p>
                        </>
                      )}
                    </>
                  ),
                  okText: '知道了',
                })
              }}
            >
              回本周期
            </Button>
            <Tooltip title="重新拉取库存和求购价数据">
              <Button
                icon={<ReloadOutlined />}
                loading={inventoryLoading}
                onClick={loadInventory}
                size="small"
              >
                刷新
              </Button>
            </Tooltip>
            <Button
              size="small"
              disabled={!items.length}
              onClick={() => {
                modal.info({
                  title: '优化建议',
                  content: (
                    <>
                      <p className="hint">{coverage}</p>
                      {!estimate.types ? (
                        '暂无足够数据'
                      ) : (
                        <>
                          <p>
                            亟需优化 {estimate.urgent} 种，求购价差{' '}
                            <Money value={estimate.urgent ? estimate.urgentSpread : null} />
                          </p>
                          <p>
                            全部可优化 {estimate.suggested} 种，求购价差{' '}
                            <Money value={estimate.suggested ? estimate.suggestedSpread : null} />
                          </p>
                          <p className="hint">
                            按可用的 7 日、30 日均租取平均。低于 ¥0.20 为亟需优化，低于 ¥0.60
                            为可优化。求购价差未扣费。
                          </p>
                        </>
                      )}
                    </>
                  ),
                  okText: '知道了',
                })
              }}
            >
              优化建议
            </Button>
            <PriceMonitor />
          </Space>
        </div>

        {inventoryError && (
          <div className="warn" role="alert">
            加载失败 · {inventoryError} {snapshot ? '，保留上次成功的库存' : ''}
          </div>
        )}
        {snapshot && (
          <>
            {mobile ? (
              <div className="inventory-hero">
                <div className="bar">
                  <span>预估综合盈亏</span>
                  <span className="hint">
                    已核算 {covered} / {count} 件
                  </span>
                </div>
                <div className="bar">
                  <strong>
                    {covered ? <Money value={composite} /> : loading || !rentTotals ? '计算中' : '待核对'}
                  </strong>
                  {covered === count && buyPriceTotal > 0 && (
                    <b className={composite >= 0 ? 'up' : 'down'}>
                      {composite > 0 ? '+' : ''}
                      {((composite * 100) / buyPriceTotal).toFixed(2)}%
                    </b>
                  )}
                </div>
                <div className="bar">
                  <span>购入 {buyPriceTotal ? show(buyPriceTotal) : '—'}</span>
                  <span>
                    {covered < count ? '已核算租金' : '在手租金'}{' '}
                    {covered
                      ? show(known.reduce((v, i) => v + (rentTotals?.get(i.templateId)?.total ?? 0), 0))
                      : '—'}
                  </span>
                </div>
                <details className="hint">
                  <summary>市场估值 {marketCount ? show(totalMarketPrice) : '—'} · 查看报价</summary>
                  市价盈亏 <Money value={totalProfit} /> · 求购价差 <Money value={totalAbsoluteProfit} />
                  <br />
                  已报价 {purchaseLoadedCount} / {totalCount} 种，合计{' '}
                  {purchaseLoadedCount ? show(totalPurchasePrice) : '—'}，未扣费
                </details>
              </div>
            ) : (
              <Metrics
                rows={[
                  [
                    covered < count ? '已核算综合盈亏' : '预估综合盈亏',
                    covered ? <Money value={composite} /> : loading || !rentTotals ? '计算中' : '待核对',
                    '已核算 ' + covered + ' / ' + count + ' 件',
                  ],
                  [
                    '购入金额',
                    buyPriceTotal ? show(buyPriceTotal) : '—',
                    totalCount + ' 种 · ' + count + ' 件',
                  ],
                  [
                    '市场估值',
                    marketCount ? show(totalMarketPrice) : '—',
                    <>
                      市价盈亏 <Money value={totalProfit} />
                    </>,
                  ],
                  [
                    '已报价总值',
                    purchaseLoadedCount ? show(totalPurchasePrice) : '—',
                    '覆盖 ' + purchaseLoadedCount + ' / ' + totalCount + ' 种',
                  ],
                  [
                    '求购价差',
                    spreads.length ? <Money value={totalAbsoluteProfit} /> : '—',
                    '未扣费 · 覆盖 ' + spreads.length + ' / ' + totalCount + ' 种',
                  ],
                ]}
              />
            )}
            <p className="hint">
              库存更新于 {snapshot} · 综合盈亏按每件估算，卖出扣 1%，同款在手租金按数量分摊。
              {mobile ? '点饰品查看组成。' : '点金额查看组成。'}
            </p>
            {(missingCost || marketCount < totalCount || marketPnl.length < totalCount) && (
              <p className="warn">
                有成本 {costCount}/{totalCount} 种 · 有市价 {marketCount}/{totalCount} 种 · 有市价盈亏{' '}
                {marketPnl.length}/{totalCount} 种。缺失项显示为 —，对应估算只统计已知部分。
              </p>
            )}
            {loading && <p className="hint">行情更新中…</p>}
            {!loading && !purchaseAllLoaded && items.length > 0 && (
              <p className="warn">
                有 {totalCount - purchaseLoadedCount} 种暂无可用报价，合计未包含这些饰品。
              </p>
            )}
            {failures.length > 0 && (
              <p className="warn">
                {failures.length} 项行情查询失败 <Button onClick={retry}>仅重试失败项</Button>
              </p>
            )}
            {items.length > 0 && rentTotals?.size === 0 && (
              <p role="alert" className="warn">
                卖单或租金查询失败{rentError ? `：${rentError}` : ''}，综合盈亏暂不可用，请刷新重试。
              </p>
            )}
            <div className="bar">
              <Input.Search
                placeholder="搜索在手饰品"
                allowClear
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ maxWidth: mobile ? '100%' : 320 }}
              />
            </div>
            {mobile ? (
              sortedItems.length ? (
                sortedItems.map((i) => {
                  const result = compositeProfit(i, false)
                  return (
                    <Entry
                      key={i.templateId}
                      label={i.commodityName}
                      note={i.assetMergeCount + ' 件 · 单件盈亏'}
                      value={
                        result ? (
                          <>
                            <Money value={result.value} />
                            <small>{((100 * result.value) / result.cost).toFixed(2)}%</small>
                          </>
                        ) : loading || !rentTotals ? (
                          '计算中'
                        ) : (
                          '待核对'
                        )
                      }
                    >
                      {breakdown(i)}
                    </Entry>
                  )
                })
              ) : (
                <p className="hint">没有匹配的饰品</p>
              )
            ) : (
              <ProTable<CommodityItem>
                rowKey="templateId"
                dataSource={sortedItems}
                columns={columns}
                loading={items.length === 0 && inventoryLoading}
                search={false}
                options={false}
                cardBordered
                scroll={{ x: 'max-content' }}
                pagination={{
                  pageSize: 50,
                  showSizeChanger: false,
                  showQuickJumper: true,
                  showTotal: (total) => (
                    <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                      共 {total} 种饰品 &nbsp;|&nbsp; 总市场价{' '}
                      <span style={{ color: 'rgba(255,255,255,0.85)' }}>¥{totalMarketPrice.toFixed(2)}</span>
                      &nbsp;|&nbsp; 总求购价{' '}
                      <span style={{ color: '#faad14' }}>
                        ¥{totalPurchasePrice.toFixed(2)}
                        {loading ? ' (加载中…)' : !purchaseAllLoaded ? ' (部分报价)' : ''}
                      </span>
                    </span>
                  ),
                }}
                locale={{ emptyText: inventoryLoading ? '正在加载库存数据…' : '暂无饰品数据' }}
              />
            )}
          </>
        )}
        {!snapshot && inventoryLoading && <Spin />}
      </div>
    </div>
  )
}
