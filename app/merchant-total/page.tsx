'use client'
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Typography,
  Button,
  Space,
  Spin,
  Tabs,
  Table,
  message,
  Tooltip,
  Popconfirm,
  InputNumber,
  Modal,
  Form,
  Input,
  DatePicker,
} from 'antd'
import { ArrowLeftOutlined, SyncOutlined, PlusOutlined, DeleteOutlined } from '@ant-design/icons'
import { Entry, useMobile, Money } from '@/components/Dashboard'
import { fen } from '@/lib/money'
import {
  type BuyOrder,
  type SellRow,
  type ApiSellOrder,
  type DbManualSellOrder,
  fen2yuan,
  formatTs,
  manualProfit,
  payout,
} from '@/lib/trades'
import { tradeColumns, PageToolbar } from '@/components/TradeColumns'
import Link from 'next/link'
import dayjs from 'dayjs'

export default function MerchantTotalPage() {
  const mobile = useMobile()
  const [costs, setCosts] = useState<Record<string, { orderNo: string; price: number }>>({})
  const [costEditor, editCost] = useState<{ no?: string; id?: number; value: number | null }>()
  const [savingCost, setSavingCost] = useState(false)
  const [sellPriceEditor, editSellPrice] = useState<{ no: string; originalFen: number; value: number | null }>()
  const [savingSellPrice, setSavingSellPrice] = useState(false)
  const [activeTab, setActiveTab] = useState('sell')
  const view = useRef({ tab: 'sell', page: 1, size: 20 })
  const [msgApi, contextHolder] = message.useMessage()

  // ── 购买记录 ──
  const [buyOrders, setBuyOrders] = useState<BuyOrder[]>([])
  const [buyLoading, setBuyLoading] = useState(false)
  const [buyPage, setBuyPage] = useState(1)
  const [buyPageSize, setBuyPageSize] = useState(20)
  const [buyHasMore, setBuyHasMore] = useState(false)

  const buyRequest = useRef<AbortController>()
  const loadBuyOrders = useCallback(
    async (page: number, pageSize?: number) => {
      buyRequest.current?.abort()
      const controller = new AbortController()
      buyRequest.current = controller
      const { signal } = controller
      setBuyLoading(true)
      try {
        const res = await fetch('/api/merchant-total/buy-list', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pageIndex: page, pageSize }),
        })
        const data = await res.json()
        if (signal.aborted) return
        if (data.ok) {
          setBuyOrders(data.orderList as BuyOrder[])
          setBuyHasMore(data.hasMore)
          setBuyPage(page)
        } else {
          msgApi.error(data.error ?? '加载失败')
        }
      } catch (e) {
        if (!signal.aborted) msgApi.error(String(e))
      } finally {
        if (!signal.aborted) setBuyLoading(false)
      }
    },
    [msgApi],
  )

  // ── 出售记录（API） ──
  const [apiSellOrders, setApiSellOrders] = useState<ApiSellOrder[]>([])
  const [sellLoading, setSellLoading] = useState(false)
  const [sellPage, setSellPage] = useState(1)
  const [sellPageSize, setSellPageSize] = useState(20)
  view.current = { tab: activeTab, page: sellPage, size: sellPageSize }
  const [sellHasMore, setSellHasMore] = useState(false)

  // ── 手动出售记录（DB） ──
  const [manualSellOrders, setManualSellOrders] = useState<DbManualSellOrder[]>([])

  // ── DB 全量购买记录（收益匹配用） ──
  const [dbBuyCount, setDbBuyCount] = useState(0)
  const [dbBuyLoading, setDbBuyLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)

  // 对 API 出售记录的手动购买价（key = orderNo）
  const [costError, setCostError] = useState(false)
  const [costLoading, setCostLoading] = useState(true)
  const [manualBuyPrices, setManualBuyPrices] = useState<Map<string, number>>(new Map())
  const [sellPriceError, setSellPriceError] = useState(false)
  const [sellPriceLoading, setSellPriceLoading] = useState(true)
  const [manualSellPrices, setManualSellPrices] = useState<Map<string, number>>(new Map())

  // ── 新增弹窗 ──
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addLoading, setAddLoading] = useState(false)
  const [addForm] = Form.useForm()

  const sellRequest = useRef<AbortController>()
  const loadApiSellOrders = useCallback(
    async (page: number, pageSize?: number) => {
      sellRequest.current?.abort()
      const controller = new AbortController()
      sellRequest.current = controller
      const { signal } = controller
      setSellLoading(true)
      try {
        const res = await fetch('/api/merchant-total/sell-list', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pageIndex: page, pageSize }),
        })
        const data = await res.json()
        if (signal.aborted) return
        if (data.ok) {
          setCosts(data.costs ?? {})
          setApiSellOrders(data.orderList as ApiSellOrder[])
          setSellHasMore(data.hasMore)
          setSellPage(page)
        } else {
          msgApi.error(data.error ?? '加载失败')
        }
      } catch (e) {
        if (!signal.aborted) msgApi.error(String(e))
      } finally {
        if (!signal.aborted) setSellLoading(false)
      }
    },
    [msgApi],
  )

  const loadManualSellOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/merchant-total/manual-sell-orders')
      const data = await res.json()
      if (data.ok) setManualSellOrders(data.orders as DbManualSellOrder[])
    } catch {
      /* non-critical */
    }
  }, [])

  const loadDbBuyOrders = useCallback(async () => {
    setDbBuyLoading(true)
    try {
      const res = await fetch('/api/merchant-total/buy-orders?count=1')
      const data = await res.json()
      if (data.ok) setDbBuyCount(data.total ?? data.orders?.length ?? 0)
    } catch {
      /* non-critical */
    } finally {
      setDbBuyLoading(false)
    }
  }, [])

  const loadManualPrices = useCallback(async () => {
    setCostLoading(true)
    try {
      const res = await fetch('/api/merchant-total/manual-price')
      const data = await res.json()
      if (data.ok) {
        const map = new Map<string, number>()
        for (const { order_no, buy_price } of data.prices as { order_no: string; buy_price: number }[]) {
          map.set(order_no, buy_price)
        }
        setManualBuyPrices(map)
        setCostError(false)
      } else setCostError(true)
    } catch {
      setCostError(true)
    } finally {
      setCostLoading(false)
    }
  }, [])

  const loadManualSellPrices = useCallback(async () => {
    setSellPriceLoading(true)
    try {
      const res = await fetch('/api/merchant-total/manual-sell-price')
      const data = await res.json()
      if (data.ok) {
        const map = new Map<string, number>()
        for (const { order_no, sell_price } of data.prices as { order_no: string; sell_price: number }[]) {
          map.set(order_no, sell_price)
        }
        setManualSellPrices(map)
        setSellPriceError(false)
      } else setSellPriceError(true)
    } catch {
      setSellPriceError(true)
    } finally {
      setSellPriceLoading(false)
    }
  }, [])

  async function updateSellPrice(remove = false) {
    if (!sellPriceEditor || savingSellPrice) return
    const { no, value } = sellPriceEditor
    if (!remove && (value == null || !Number.isFinite(value) || value < 0)) {
      msgApi.warning('请输入有效出售价')
      return
    }
    setSavingSellPrice(true)
    try {
      const res = await fetch('/api/merchant-total/manual-sell-price', {
        method: remove ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(remove ? { orderNo: no } : { orderNo: no, sellPrice: value }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw Error(data.error || '操作失败')
      setManualSellPrices((prev) => {
        const next = new Map(prev)
        if (remove) next.delete(no)
        else next.set(no, value!)
        return next
      })
      editSellPrice(undefined)
    } catch {
      msgApi.error('未能保存，请刷新核对')
    } finally {
      setSavingSellPrice(false)
    }
  }

  async function updateCost(remove = false) {
    if (!costEditor || savingCost) return
    const { id, no, value } = costEditor
    if (!remove && (value == null || value < 0)) {
      msgApi.warning('请输入有效购入价')
      return
    }
    setSavingCost(true)
    try {
      const res = await fetch('/api/merchant-total/' + (id ? 'manual-sell-orders' : 'manual-price'), {
        method: id ? 'PATCH' : remove ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(id ? { id, buyPriceFen: fen(value!) } : { orderNo: no, buyPrice: value }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw Error(data.error || '操作失败')
      if (id) await loadManualSellOrders()
      else
        setManualBuyPrices((prev) => {
          const next = new Map(prev)
          if (remove) next.delete(no!)
          else next.set(no!, value!)
          return next
        })
      editCost(undefined)
    } catch {
      msgApi.error('未能保存，请刷新核对')
    } finally {
      setSavingCost(false)
    }
  }
  const syncBuyOrders = useCallback(async () => {
    setSyncing(true)
    msgApi.loading({ content: '正在同步购买记录…', key: 'sync-buy', duration: 0 })
    try {
      const res = await fetch('/api/merchant-total/buy-orders/sync', { method: 'POST' })
      const data = await res.json()
      if (data.ok) {
        msgApi.success({
          content: `同步完成：新增 ${data.added} 条，共拉取 ${data.totalFetched} 条（${data.pages} 页），DB 共 ${data.totalInDb} 条`,
          key: 'sync-buy',
          duration: 6,
        })
        loadDbBuyOrders()
        if (view.current.tab === 'sell') loadApiSellOrders(view.current.page, view.current.size)
      } else {
        msgApi.error({ content: `同步失败: ${data.error}`, key: 'sync-buy', duration: 5 })
      }
    } catch (e) {
      msgApi.error({ content: String(e), key: 'sync-buy', duration: 5 })
    } finally {
      setSyncing(false)
    }
  }, [msgApi, loadDbBuyOrders, loadApiSellOrders])

  const handleAddSellOrder = useCallback(async () => {
    try {
      const values = await addForm.validateFields()
      setAddLoading(true)
      const sellPriceFen = Math.round(values.sellPrice * 100)
      const buyPriceFen = values.buyPrice == null ? null : fen(values.buyPrice)
      const finishTime = (values.finishTime as dayjs.Dayjs).valueOf()
      const res = await fetch('/api/merchant-total/manual-sell-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commodityName: values.commodityName,
          exteriorName: values.exteriorName ?? '',
          abrade: values.abrade ?? '',
          sellPriceFen,
          buyPriceFen,
          finishTime,
        }),
      })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('添加成功')
        addForm.resetFields()
        setAddModalOpen(false)
        loadManualSellOrders()
      } else {
        msgApi.error(data.error ?? '添加失败')
      }
    } catch {
      /* validation error */
    } finally {
      setAddLoading(false)
    }
  }, [addForm, msgApi, loadManualSellOrders])

  const deleteManualSellOrder = useCallback(
    async (id: number) => {
      try {
        const res = await fetch('/api/merchant-total/manual-sell-orders', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        })
        const data = await res.json()
        if (data.ok) {
          msgApi.success('已删除')
          setManualSellOrders((prev) => prev.filter((o) => o.id !== id))
        } else {
          msgApi.error(data.error ?? '删除失败')
        }
      } catch (e) {
        msgApi.error(String(e))
      }
    },
    [msgApi],
  )

  useEffect(() => {
    if (activeTab === 'buy') loadBuyOrders(1, buyPageSize)
    if (activeTab === 'sell') {
      loadApiSellOrders(1, sellPageSize)
      loadDbBuyOrders()
      loadManualPrices()
      loadManualSellPrices()
      loadManualSellOrders()
    }
    return () => {
      buyRequest.current?.abort()
      sellRequest.current?.abort()
    }
  }, [activeTab]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── API 出售行 ──
  const apiSellRows = useMemo<SellRow[]>(
    () =>
      apiSellOrders.map((o) => {
        const customSell = manualSellPrices.get(o.orderNo)
        return {
          key: o.orderNo,
          isManual: false,
          orderNo: o.orderNo,
          commodityName: o.productDetail?.commodityName ?? '',
          exteriorName: o.productDetail?.exteriorName ?? '',
          abrade: o.productDetail?.abrade ?? null,
          iconUrl: o.productDetail?.iconUrl ?? '',
          sellAmountFen: customSell != null ? fen(customSell) : o.totalAmount,
          originalSellAmountFen: o.totalAmount,
          isSellPriceManual: customSell != null,
          fee: customSell != null ? null : o.totalFeeAmount,
          finishOrderTime: o.finishOrderTime,
          buyerUserName: o.buyerUserName ?? '',
        }
      }),
    [apiSellOrders, manualSellPrices],
  )

  // ── 汇总 ──
  const buyTotalAmount = buyOrders.reduce((s, o) => s + (o.totalAmount ?? 0), 0)

  const sellTotalAmount = apiSellRows.reduce((s, r) => s + r.sellAmountFen, 0)
  function cost(row: SellRow) {
    if (costError || costLoading || sellPriceError || sellPriceLoading) return undefined
    return manualBuyPrices.get(row.key) ?? costs[row.key]?.price
  }
  function profit(row: SellRow) {
    const n = cost(row)
    return n == null ? null : (fen(payout(row)) - fen(n)) / 100
  }
  const sellTotalProfit = apiSellRows.reduce((s, r) => s + fen(profit(r) ?? 0), 0) / 100
  const matchedCount = apiSellRows.filter((r) => profit(r) != null).length
  const manualMatched = manualSellOrders.filter((o) => o.cost_known).length
  const manualTotalAmount = manualSellOrders.reduce((s, r) => s + r.sell_price_fen, 0)
  const manualTotalProfit = manualSellOrders.reduce((s, r) => s + fen(manualProfit(r) ?? 0), 0) / 100
  function costButton(r: SellRow) {
    if (costError || costLoading) return null
    const n = manualBuyPrices.get(r.key) ?? costs[r.key]?.price
    return (
      <Button size="small" type="link" onClick={() => editCost({ no: r.key, value: n ?? null })}>
        {n == null ? '补成本' : (manualBuyPrices.has(r.key) ? '手填 ' : '购入 ') + '¥' + n.toFixed(2)}
      </Button>
    )
  }
  function sellPriceButton(r: SellRow) {
    if (sellPriceError || sellPriceLoading) {
      return <span style={{ color: '#52c41a', fontWeight: 500 }}>¥{fen2yuan(r.sellAmountFen)}</span>
    }
    const label = `${r.isSellPriceManual ? '手填 ' : ''}¥${fen2yuan(r.sellAmountFen)}`
    const tip = r.isSellPriceManual
      ? `平台原价 ¥${fen2yuan(r.originalSellAmountFen ?? r.sellAmountFen)}，按自定义出售价估算 1% 手续费，点击修改或清除`
      : '点击自定义出售价'
    return (
      <Tooltip title={tip}>
        <Button
          size="small"
          type="link"
          style={{ paddingInline: 0, color: r.isSellPriceManual ? '#faad14' : '#52c41a', fontWeight: 500 }}
          onClick={() =>
            editSellPrice({
              no: r.key,
              originalFen: r.originalSellAmountFen ?? r.sellAmountFen,
              value: r.sellAmountFen / 100,
            })
          }
        >
          {label}
        </Button>
      </Tooltip>
    )
  }
  const manualActions = (r: DbManualSellOrder) => (
    <Space>
      <Button
        size="small"
        onClick={() => editCost({ id: r.id, value: r.cost_known ? r.buy_price_fen / 100 : null })}
      >
        {r.cost_known ? '改成本' : '补成本'}
      </Button>
      <Popconfirm title="删除这笔手动出售记录？" onConfirm={() => deleteManualSellOrder(r.id)}>
        <Button type="text" danger aria-label="删除手动出售" icon={<DeleteOutlined />} />
      </Popconfirm>
    </Space>
  )
  const { buyColumns, sellColumns, manualColumns } = tradeColumns(
    profit,
    costButton,
    manualActions,
    sellPriceButton,
  )
  return (
    <div style={{ minHeight: '100vh', background: '#10161d', padding: 'clamp(12px, 3vw, 24px)' }}>
      {contextHolder}
      <div style={{ maxWidth: 1400, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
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
            历史交易
          </Typography.Title>
        </div>

        {costError && (
          <div className="warn">
            手填成本加载失败，暂停计算收益。<Button onClick={loadManualPrices}>重试</Button>
          </div>
        )}
        {sellPriceError && (
          <div className="warn">
            自定义出售价加载失败，暂停计算收益。<Button onClick={loadManualSellPrices}>重试</Button>
          </div>
        )}
        <p className="hint">
          按实际成交手续费计算，未提供时按 1% 估算。点击出售价可自定义真实卖出价，点击成本可手工核对。
        </p>
        <Modal
          title="自定义出售价"
          open={!!sellPriceEditor}
          onCancel={() => editSellPrice(undefined)}
          onOk={() => updateSellPrice()}
          confirmLoading={savingSellPrice}
          okText="保存"
          cancelText="取消"
        >
          <p className="hint">
            {sellPriceEditor?.no} · 平台原价 ¥{fen2yuan(sellPriceEditor?.originalFen ?? 0)}
            <br />
            保存后按自定义出售价估算 1% 手续费，清除后恢复平台成交价。
          </p>
          <InputNumber
            prefix="¥"
            min={0}
            precision={2}
            value={sellPriceEditor?.value}
            onChange={(value) => editSellPrice((prev) => (prev ? { ...prev, value } : undefined))}
            placeholder="实际出售价"
            style={{ width: '100%', marginBottom: 12 }}
          />
          {sellPriceEditor?.no && manualSellPrices.has(sellPriceEditor.no) && (
            <Popconfirm title="清除自定义出售价并恢复平台成交价？" onConfirm={() => updateSellPrice(true)}>
              <Button danger>清除自定义出售价</Button>
            </Popconfirm>
          )}
        </Modal>
        <Modal
          title="核对购入成本"
          open={!!costEditor}
          onCancel={() => editCost(undefined)}
          onOk={() => updateCost()}
          confirmLoading={savingCost}
          okText="保存"
          cancelText="取消"
        >
          <p className="hint">
            {costEditor?.no || '手工出售'}{' '}
            {costEditor?.no && costs[costEditor.no] ? ' · 匹配买单 ' + costs[costEditor.no].orderNo : ''}
          </p>
          <InputNumber
            prefix="¥"
            min={0}
            precision={2}
            value={costEditor?.value}
            onChange={(value) => editCost((prev) => (prev ? { ...prev, value } : undefined))}
            placeholder="购入价"
            style={{ width: '100%' }}
          />
          {costEditor?.no && manualBuyPrices.has(costEditor.no) && (
            <Popconfirm title="清除手填成本并恢复自动匹配？" onConfirm={() => updateCost(true)}>
              <Button danger>清除手填成本</Button>
            </Popconfirm>
          )}
        </Modal>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'sell',
              label: '出售记录',
              children: (
                <div>
                  {/* 工具栏 */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                      marginBottom: 8,
                      padding: '8px 12px',
                      background: 'rgba(255,255,255,0.03)',
                      borderRadius: 6,
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <Space size={12}>
                      <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                        购买记录库：
                        {dbBuyLoading ? (
                          <>
                            <Spin size="small" style={{ marginLeft: 6 }} /> 加载中
                          </>
                        ) : (
                          <strong style={{ color: dbBuyCount > 0 ? '#52c41a' : '#faad14', marginLeft: 4 }}>
                            {dbBuyCount} 条
                          </strong>
                        )}
                      </span>
                      {dbBuyCount === 0 && !dbBuyLoading && (
                        <span style={{ color: '#faad14', fontSize: 12 }}>请先同步购买记录以计算收益</span>
                      )}
                      {!dbBuyLoading && (
                        <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                          本页已核算 {matchedCount} / {apiSellRows.length} 笔 · 收益{' '}
                          <Money value={matchedCount ? sellTotalProfit : null} />
                        </span>
                      )}
                    </Space>
                    <Tooltip title="从悠悠有品拉取全量已完成购买记录，存入本地数据库">
                      <Button
                        size="small"
                        icon={<SyncOutlined spin={syncing} />}
                        loading={syncing}
                        onClick={syncBuyOrders}
                      >
                        同步购买记录
                      </Button>
                    </Tooltip>
                  </div>

                  <PageToolbar
                    count={apiSellRows.length}
                    totalAmount={sellTotalAmount}
                    pageSize={sellPageSize}
                    page={sellPage}
                    hasMore={sellHasMore}
                    loading={sellLoading}
                    amountLabel="合计出售"
                    amountColor="#52c41a"
                    onPageSizeChange={(v) => {
                      setSellPageSize(v)
                      loadApiSellOrders(1, v)
                    }}
                    onRefresh={() => loadApiSellOrders(sellPage, sellPageSize)}
                    onPrev={() => loadApiSellOrders(sellPage - 1, sellPageSize)}
                    onNext={() => loadApiSellOrders(sellPage + 1, sellPageSize)}
                  />
                  {mobile && apiSellRows.length ? (
                    apiSellRows.map((r) => (
                      <Entry
                        key={r.key}
                        label={r.commodityName}
                        note={formatTs(r.finishOrderTime)}
                        value={<Money value={profit(r)} />}
                      >
                        卖出 {sellPriceButton(r)} · 净到手 ¥{payout(r).toFixed(2)}
                        <br />
                        磨损 {r.abrade || '未知'} · {r.buyerUserName}
                        <br />
                        {costButton(r)}
                      </Entry>
                    ))
                  ) : (
                    <Table<SellRow>
                      rowKey="key"
                      dataSource={apiSellRows}
                      columns={sellColumns}
                      loading={sellLoading}
                      pagination={false}
                      scroll={{ x: 'max-content' }}
                      size="small"
                      locale={{ emptyText: sellLoading ? '加载中…' : '暂无出售记录' }}
                      summary={() =>
                        apiSellRows.length > 0 ? (
                          <Table.Summary.Row>
                            <Table.Summary.Cell index={0} colSpan={2}>
                              <span style={{ color: '#a8b7c6', fontSize: 12 }}>本页合计</span>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={2} align="right">
                              <span style={{ color: '#52c41a', fontWeight: 600 }}>
                                ¥{fen2yuan(sellTotalAmount)}
                              </span>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={3} colSpan={2} />
                            <Table.Summary.Cell index={5} align="right">
                              <Money value={matchedCount ? sellTotalProfit : null} />
                            </Table.Summary.Cell>
                          </Table.Summary.Row>
                        ) : undefined
                      }
                    />
                  )}

                  {/* ── 手动出售记录 ── */}
                  <div style={{ marginTop: 32 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <Space size={16}>
                        <Typography.Text
                          style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, fontWeight: 500 }}
                        >
                          手动出售记录
                        </Typography.Text>
                        <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                          共{' '}
                          <strong style={{ color: 'rgba(255,255,255,0.65)' }}>
                            {manualSellOrders.length}
                          </strong>{' '}
                          条
                        </span>
                        {manualSellOrders.length > 0 && (
                          <>
                            <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                              合计出售{' '}
                              <strong style={{ color: '#52c41a' }}>¥{fen2yuan(manualTotalAmount)}</strong>
                            </span>
                            <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                              已核算 {manualMatched} / {manualSellOrders.length} 笔 · 收益{' '}
                              <Money value={manualMatched ? manualTotalProfit : null} />
                            </span>
                          </>
                        )}
                      </Space>
                      <Button
                        size="small"
                        icon={<PlusOutlined />}
                        type="primary"
                        onClick={() => setAddModalOpen(true)}
                      >
                        新增
                      </Button>
                    </div>
                    {mobile && manualSellOrders.length ? (
                      manualSellOrders.map((r) => (
                        <Entry
                          key={r.id}
                          label={r.commodity_name}
                          note={formatTs(r.finish_time)}
                          value={<Money value={manualProfit(r)} />}
                        >
                          出售 ¥{fen2yuan(r.sell_price_fen)} · 购入{' '}
                          {r.cost_known ? '¥' + fen2yuan(r.buy_price_fen) : '待补'}
                          <br />
                          {manualActions(r)}
                        </Entry>
                      ))
                    ) : (
                      <Table<DbManualSellOrder>
                        rowKey="id"
                        dataSource={manualSellOrders}
                        columns={manualColumns}
                        pagination={false}
                        scroll={{ x: 'max-content' }}
                        size="small"
                        locale={{ emptyText: '暂无手动出售记录，点击右上角「新增」添加' }}
                        summary={() =>
                          manualSellOrders.length > 0 ? (
                            <Table.Summary.Row>
                              <Table.Summary.Cell index={0} colSpan={2}>
                                <span style={{ color: '#a8b7c6', fontSize: 12 }}>合计</span>
                              </Table.Summary.Cell>
                              <Table.Summary.Cell index={2} align="right">
                                <span style={{ color: '#52c41a', fontWeight: 600 }}>
                                  ¥{fen2yuan(manualTotalAmount)}
                                </span>
                              </Table.Summary.Cell>
                              <Table.Summary.Cell index={3} />
                              <Table.Summary.Cell index={4} align="right">
                                <Money value={manualMatched ? manualTotalProfit : null} />
                              </Table.Summary.Cell>
                              <Table.Summary.Cell index={5} colSpan={2} />
                            </Table.Summary.Row>
                          ) : undefined
                        }
                      />
                    )}
                  </div>
                </div>
              ),
            },
            {
              key: 'buy',
              label: '购买记录',
              children: (
                <div>
                  <PageToolbar
                    count={buyOrders.length}
                    totalAmount={buyTotalAmount}
                    pageSize={buyPageSize}
                    page={buyPage}
                    hasMore={buyHasMore}
                    loading={buyLoading}
                    amountLabel="合计支出"
                    amountColor="#ff4d4f"
                    onPageSizeChange={(v) => {
                      setBuyPageSize(v)
                      loadBuyOrders(1, v)
                    }}
                    onRefresh={() => loadBuyOrders(buyPage, buyPageSize)}
                    onPrev={() => loadBuyOrders(buyPage - 1, buyPageSize)}
                    onNext={() => loadBuyOrders(buyPage + 1, buyPageSize)}
                  />
                  {mobile && buyOrders.length ? (
                    buyOrders.map((r) => (
                      <Entry
                        key={r.orderNo}
                        label={r.productDetail?.commodityName}
                        note={formatTs(r.finishOrderTime)}
                        value={'¥' + fen2yuan(r.totalAmount)}
                      >
                        磨损 {r.productDetail?.abrade} · {r.sellerUserName}
                        <br />
                        {r.orderNo}
                      </Entry>
                    ))
                  ) : (
                    <Table<BuyOrder>
                      rowKey="orderNo"
                      dataSource={buyOrders}
                      columns={buyColumns}
                      loading={buyLoading}
                      pagination={false}
                      scroll={{ x: 'max-content' }}
                      size="small"
                      locale={{ emptyText: buyLoading ? '加载中…' : '暂无购买记录' }}
                      summary={() =>
                        buyOrders.length > 0 ? (
                          <Table.Summary.Row>
                            <Table.Summary.Cell index={0} colSpan={2}>
                              <span style={{ color: '#a8b7c6', fontSize: 12 }}>本页合计</span>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={2} align="right">
                              <span style={{ color: '#ff4d4f', fontWeight: 600 }}>
                                ¥{fen2yuan(buyTotalAmount)}
                              </span>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={3} colSpan={3} />
                          </Table.Summary.Row>
                        ) : undefined
                      }
                    />
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* 新增出售记录弹窗 */}
      <Modal
        title="新增出售记录"
        open={addModalOpen}
        onOk={handleAddSellOrder}
        onCancel={() => {
          setAddModalOpen(false)
          addForm.resetFields()
        }}
        confirmLoading={addLoading}
        okText="添加"
        cancelText="取消"
        width={440}
      >
        <Form form={addForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item
            name="commodityName"
            label="饰品名称"
            rules={[{ required: true, message: '请输入饰品名称' }]}
          >
            <Input placeholder="例：AK-47 | 火蛇" />
          </Form.Item>
          <Space style={{ width: '100%' }} size={12}>
            <Form.Item name="exteriorName" label="磨损等级" style={{ flex: 1 }}>
              <Input placeholder="例：崭新出厂" />
            </Form.Item>
            <Form.Item name="abrade" label="磨损值" style={{ flex: 1 }}>
              <Input placeholder="例：0.01234" />
            </Form.Item>
          </Space>
          <Space style={{ width: '100%' }} size={12}>
            <Form.Item
              name="sellPrice"
              label="出售价（元）"
              rules={[{ required: true, message: '请输入出售价' }]}
              style={{ flex: 1 }}
            >
              <InputNumber min={0} step={0.01} precision={2} prefix="¥" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="buyPrice" label="购入价（元）" style={{ flex: 1 }}>
              <InputNumber min={0} step={0.01} precision={2} prefix="¥" style={{ width: '100%' }} />
            </Form.Item>
          </Space>
          <Form.Item
            name="finishTime"
            label="成交时间"
            rules={[{ required: true, message: '请选择成交时间' }]}
            initialValue={dayjs()}
          >
            <DatePicker showTime style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
