'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Button, Spin, Tag, Modal, message, Input, InputNumber, Select, Popconfirm, Badge } from 'antd'
import { BellOutlined, DeleteOutlined, ReloadOutlined } from '@ant-design/icons'
interface MonitorItem {
  id: string // Date.now().toString()
  item_name: string
  template_id: number | null
  target_price: number
}

function formatLastPoll(d: Date): string {
  const diff = Math.floor((Date.now() - d.getTime()) / 1000)
  if (diff < 60) return `${diff}秒前`
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`
  return `${Math.floor(diff / 3600)}小时前`
}

const MONITOR_KEY = 'price_monitor_items'
function readMonitorStorage(): MonitorItem[] {
  try {
    const raw = localStorage.getItem(MONITOR_KEY)
    if (raw) {
      const data = JSON.parse(raw)
      if (Array.isArray(data)) return data.filter((i) => i && i.id && Number.isFinite(i.target_price))
    }
  } catch {}
  return []
}
function writeMonitorStorage(items: MonitorItem[]): boolean {
  try {
    localStorage.setItem(MONITOR_KEY, JSON.stringify(items))
    return true
  } catch {
    return false
  }
}

export default function PriceMonitor() {
  const poll = useRef<AbortController>()
  const [pollError, setPollError] = useState('')
  const [modal, modalContextHolder] = Modal.useModal()
  const [msgApi, msgContextHolder] = message.useMessage()

  // — 价格监听（独立于关注列表，存 localStorage）—
  const [monitorItems, setMonitorItems] = useState<MonitorItem[]>([])
  const [monitorPrices, setMonitorPrices] = useState<Map<string, number | null | 'loading'>>(new Map())
  const [monitorPolling, setMonitorPolling] = useState(false)
  const [monitorLastPoll, setMonitorLastPoll] = useState<Date | null>(null)
  const [addMonitorOpen, setAddMonitorOpen] = useState(false)
  const [monitorSearchKw, setMonitorSearchKw] = useState('')
  const [monitorSearchLoading, setMonitorSearchLoading] = useState(false)
  const [monitorSearchResults, setMonitorSearchResults] = useState<
    Array<{ templateId: number; commodityName: string }>
  >([])
  const [monitorSelectedId, setMonitorSelectedId] = useState<number | null>(null)
  const [monitorTargetPrice, setMonitorTargetPrice] = useState<number | null>(null)
  const [monitorAddName, setMonitorAddName] = useState('')
  const [monitorPriceLoadingForAdd, setMonitorPriceLoadingForAdd] = useState(false)
  const alertedIdsRef = useRef<Set<string>>(new Set())
  const monitorItemsRef = useRef<MonitorItem[]>([])

  // — 价格监听逻辑（完全独立，数据存 localStorage）—
  useEffect(() => {
    monitorItemsRef.current = monitorItems
  }, [monitorItems])

  const loadMonitorItems = useCallback(() => {
    setMonitorItems(readMonitorStorage())
  }, [])

  const pollMonitorPrices = useCallback(
    async (items: MonitorItem[]) => {
      const targets = items.filter((i) => i.template_id != null && i.target_price > 0)
      if (poll.current) return
      if (targets.length === 0) return
      const controller = new AbortController()
      poll.current = controller
      const { signal } = controller
      let failed = 0
      setMonitorPolling(true)
      try {
        for (const item of targets) {
          if (signal.aborted) return
          try {
            const r = await fetch(`/api/commodity/purchase-price?templateId=${item.template_id}`, { signal })
            const d = await r.json()
            if (signal.aborted) return
            const price: number | null = d.purchasePrice ?? null
            if (!r.ok) failed++
            if (price != null && price < item.target_price) alertedIdsRef.current.delete(item.id)
            setMonitorPrices((prev) => new Map(prev).set(item.id, price))
            if (
              typeof price === 'number' &&
              price >= item.target_price &&
              !alertedIdsRef.current.has(item.id)
            ) {
              alertedIdsRef.current.add(item.id)
              modal.success({
                title: '🎯 求购价达标提醒',
                content: (
                  <div style={{ paddingTop: 8 }}>
                    <div style={{ marginBottom: 8, fontSize: 14, fontWeight: 600 }}>{item.item_name}</div>
                    <div style={{ fontSize: 13 }}>
                      当前求购价{' '}
                      <span style={{ color: 'var(--mint)', fontWeight: 600 }}>¥{price.toFixed(2)}</span>
                      ，已达到你设置的目标价{' '}
                      <span style={{ color: 'var(--violet)', fontWeight: 600 }}>
                        ¥{item.target_price.toFixed(2)}
                      </span>
                      ！
                    </div>
                  </div>
                ),
                okText: '知道了',
              })
            }
          } catch {
            if (signal.aborted) return
            failed++
            setMonitorPrices((prev) => new Map(prev).set(item.id, null))
          }
          await new Promise<void>((resolve) => {
            const done = () => {
              clearTimeout(timer)
              signal.removeEventListener('abort', done)
              resolve()
            }
            const timer = setTimeout(done, 600)
            signal.addEventListener('abort', done, { once: true })
          })
        }
        if (!signal.aborted) setMonitorLastPoll(new Date())
      } finally {
        if (!signal.aborted) {
          poll.current = undefined
          setPollError(failed ? failed + ' 项检测失败' : '')
          setMonitorPolling(false)
        }
      }
    },
    [modal],
  )

  // 页面加载时从 localStorage 读取监听项
  useEffect(() => {
    loadMonitorItems()
  }, [loadMonitorItems])

  // 有监听项时初始化 loading 并启动 60s 轮询
  useEffect(() => {
    if (monitorItems.length === 0) {
      setMonitorPolling(false)
      setPollError('')
      return
    }
    setMonitorPrices((prev) => {
      const next = new Map(prev)
      monitorItems.forEach((i) => {
        if (i.template_id != null && !next.has(i.id)) next.set(i.id, 'loading')
      })
      return next
    })
    pollMonitorPrices(monitorItemsRef.current)
    const timer = setInterval(() => pollMonitorPrices(monitorItemsRef.current), 60_000)
    return () => {
      clearInterval(timer)
      poll.current?.abort()
      poll.current = undefined
    }
  }, [monitorItems, pollMonitorPrices])

  const handleMonitorSearch = useCallback(async () => {
    const kw = monitorSearchKw.trim()
    if (!kw) return
    setMonitorSearchLoading(true)
    setMonitorSearchResults([])
    setMonitorSelectedId(null)
    try {
      const res = await fetch(`/api/commodity/search?keyword=${encodeURIComponent(kw)}`)
      const data = await res.json()
      if (data.ok) setMonitorSearchResults(data.items)
      else msgApi.warning('搜索失败')
    } catch {
      msgApi.warning('搜索请求失败')
    } finally {
      setMonitorSearchLoading(false)
    }
  }, [monitorSearchKw, msgApi])

  const handleMonitorAdd = useCallback(() => {
    if (!monitorSelectedId) {
      msgApi.warning('请在搜索结果选择饰品')
      return
    }
    if (!monitorAddName.trim()) {
      msgApi.warning('请输入饰品名称')
      return
    }
    if (!monitorTargetPrice || monitorTargetPrice <= 0) {
      msgApi.warning('请输入有效的目标价')
      return
    }
    const newItem: MonitorItem = {
      id: Date.now().toString(),
      item_name: monitorAddName.trim(),
      template_id: monitorSelectedId,
      target_price: monitorTargetPrice,
    }
    if (!writeMonitorStorage([...readMonitorStorage(), newItem])) {
      msgApi.error('浏览器未允许保存监听')
      return
    }
    msgApi.success('监听已添加')
    setAddMonitorOpen(false)
    setMonitorSearchKw('')
    setMonitorSearchResults([])
    setMonitorSelectedId(null)
    setMonitorTargetPrice(null)
    setMonitorAddName('')
    loadMonitorItems()
  }, [monitorAddName, monitorTargetPrice, monitorSelectedId, msgApi, loadMonitorItems])

  const handleMonitorDelete = useCallback(
    (id: string) => {
      alertedIdsRef.current.delete(id)
      setMonitorPrices((prev) => {
        const next = new Map(prev)
        next.delete(id)
        return next
      })
      if (!writeMonitorStorage(readMonitorStorage().filter((i) => i.id !== id))) {
        msgApi.error('无法保存删除结果')
        return
      }
      loadMonitorItems()
    },
    [loadMonitorItems, msgApi],
  )

  const monitorAlertCount = monitorItems.filter((item) => {
    const price = monitorPrices.get(item.id)
    return item.target_price > 0 && typeof price === 'number' && price >= item.target_price
  }).length

  return (
    <>
      {modalContextHolder}
      {msgContextHolder}
      <Badge count={monitorAlertCount}>
        <Button icon={<BellOutlined />} onClick={() => setAddMonitorOpen(true)}>
          价格监听 {monitorItems.length || ''}
        </Button>
      </Badge>
      {pollError && <span className="warn">{pollError}</span>}
      {/* 价格监听弹窗 */}
      <Modal
        title="价格监听"
        open={addMonitorOpen}
        onOk={handleMonitorAdd}
        onCancel={() => {
          setAddMonitorOpen(false)
          setMonitorSearchKw('')
          setMonitorSearchResults([])
          setMonitorSelectedId(null)
          setMonitorTargetPrice(null)
          setMonitorAddName('')
        }}
        okText="添加"
        cancelText="关闭"
        width="min(580px, 95vw)"
      >
        <div style={{ marginTop: 8 }}>
          <div className="bar">
            <span className="hint">仅本设备打开库存页时每分钟检查，跌破后再次达标会提醒。</span>
            <Button
              icon={<ReloadOutlined />}
              loading={monitorPolling}
              onClick={() => pollMonitorPrices(monitorItemsRef.current)}
            >
              立即检测
            </Button>
          </div>
          {/* 当前监听列表 */}
          {monitorItems.length > 0 ? (
            <div style={{ marginBottom: 16 }}>
              <div style={{ marginBottom: 8, fontSize: 12, color: '#a8b7c6' }}>
                当前监听中 · 每 60 秒自动检测
                {monitorPolling && <Spin size="small" style={{ marginLeft: 8 }} />}
                {monitorLastPoll && (
                  <span style={{ marginLeft: 8 }}>· 上次检测 {formatLastPoll(monitorLastPoll)}</span>
                )}
              </div>
              <div
                style={{ border: '1px solid rgba(255,255,255,0.06)', borderRadius: 6, overflow: 'hidden' }}
              >
                {monitorItems.map((item, idx) => {
                  const price = monitorPrices.get(item.id)
                  const reached = typeof price === 'number' && price >= item.target_price
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        padding: '8px 12px',
                        gap: 8,
                        background: idx % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent',
                        borderBottom:
                          idx < monitorItems.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none',
                      }}
                    >
                      {/* 名称 */}
                      <span
                        style={{
                          flex: 1,
                          fontSize: 13,
                          color: reached ? 'var(--mint)' : 'rgba(255,255,255,0.85)',
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.item_name}
                      </span>
                      {/* 目标价 */}
                      <span style={{ fontSize: 12, color: '#a8b7c6', whiteSpace: 'nowrap' }}>
                        目标 <span style={{ color: 'var(--violet)' }}>¥{item.target_price.toFixed(2)}</span>
                      </span>
                      {/* 当前价 */}
                      <span style={{ fontSize: 12, whiteSpace: 'nowrap', minWidth: 70, textAlign: 'right' }}>
                        {item.template_id == null ? (
                          <span style={{ color: 'rgba(255,255,255,0.2)' }}>无价格</span>
                        ) : price === 'loading' ? (
                          <Spin size="small" />
                        ) : price == null ? (
                          <span style={{ color: 'rgba(255,255,255,0.2)' }}>—</span>
                        ) : (
                          <span
                            style={{ color: reached ? 'var(--mint)' : 'rgba(255,255,255,0.65)', fontWeight: 500 }}
                          >
                            当前 ¥{price.toFixed(2)}
                          </span>
                        )}
                      </span>
                      {/* 状态 */}
                      <span style={{ minWidth: 52, textAlign: 'center' }}>
                        {reached ? (
                          <Tag color="success" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                            ✅ 达标
                          </Tag>
                        ) : item.template_id != null && typeof price === 'number' ? (
                          <Tag color="default" style={{ color: '#a8b7c6', marginInlineEnd: 0, fontSize: 11 }}>
                            监听中
                          </Tag>
                        ) : null}
                      </span>
                      {/* 删除 */}
                      <Popconfirm
                        title="删除此监听项？"
                        onConfirm={() => handleMonitorDelete(item.id)}
                        okText="删除"
                        cancelText="取消"
                      >
                        <Button
                          type="text"
                          size="small"
                          danger
                          aria-label="删除监听"
                          icon={<DeleteOutlined />}
                          style={{ flexShrink: 0 }}
                        />
                      </Popconfirm>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <div
              style={{
                marginBottom: 16,
                color: '#94a6b8',
                fontSize: 12,
                textAlign: 'center',
                padding: '8px 0',
              }}
            >
              暂无监听项
            </div>
          )}

          {/* 分割线 */}
          <div
            style={{
              borderTop: '1px solid rgba(255,255,255,0.08)',
              marginBottom: 16,
              paddingTop: 16,
              fontSize: 13,
              color: 'rgba(255,255,255,0.55)',
              fontWeight: 500,
            }}
          >
            添加新监听
          </div>

          {/* 搜索饰品 */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 6, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>饰品名称搜索</div>
            <Input.Search
              placeholder="输入关键词搜索饰品"
              value={monitorSearchKw}
              onChange={(e) => {
                setMonitorSearchKw(e.target.value)
                setMonitorSelectedId(null)
                setMonitorSearchResults([])
                setMonitorAddName('')
              }}
              onSearch={handleMonitorSearch}
              loading={monitorSearchLoading}
              enterButton="搜索"
              allowClear
            />
          </div>

          {/* 搜索结果下拉 */}
          {monitorSearchResults.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ marginBottom: 6, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>
                选择匹配饰品
              </div>
              <Select
                placeholder="选择饰品（自动填入名称和当前求购价）"
                style={{ width: '100%' }}
                allowClear
                value={monitorSelectedId ?? undefined}
                onChange={async (val: number | undefined) => {
                  if (val == null) {
                    setMonitorSelectedId(null)
                    return
                  }
                  const matched = monitorSearchResults.find((r) => r.templateId === val)
                  setMonitorSelectedId(val)
                  if (matched) setMonitorAddName(matched.commodityName)
                  setMonitorPriceLoadingForAdd(true)
                  setMonitorTargetPrice(null)
                  try {
                    const r = await fetch(`/api/commodity/purchase-price?templateId=${val}`)
                    const d = await r.json()
                    if (d.purchasePrice != null) setMonitorTargetPrice(d.purchasePrice)
                  } catch {
                    /* ignore */
                  } finally {
                    setMonitorPriceLoadingForAdd(false)
                  }
                }}
                options={monitorSearchResults.map((r) => ({
                  value: r.templateId,
                  label: `${r.commodityName}（ID: ${r.templateId}）`,
                }))}
              />
            </div>
          )}

          {/* 饰品名称 */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 6, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>饰品名称</div>
            <Input
              readOnly
              placeholder="请先搜索并选择模板"
              value={monitorAddName}
              onChange={(e) => setMonitorAddName(e.target.value)}
            />
          </div>

          {/* 目标价 */}
          <div>
            <div style={{ marginBottom: 6, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>
              目标求购价（元）
              {monitorPriceLoadingForAdd && <Spin size="small" style={{ marginLeft: 8 }} />}
            </div>
            <InputNumber
              style={{ width: '100%' }}
              min={0.01}
              step={0.01}
              precision={2}
              prefix="¥"
              placeholder={monitorPriceLoadingForAdd ? '获取当前价中…' : '当求购价 ≥ 此值时弹窗提醒'}
              value={monitorTargetPrice ?? undefined}
              onChange={(v) => setMonitorTargetPrice(v)}
              disabled={monitorPriceLoadingForAdd}
            />
          </div>
        </div>
      </Modal>
    </>
  )
}
