'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Typography,
  Button,
  Tooltip,
  message,
  Badge,
  Space,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  InputNumber,
} from 'antd'
import { SyncOutlined, ClockCircleOutlined, ApartmentOutlined, KeyOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import Reprice from '@/components/Reprice'
import { netRent } from '@/lib/money'
import StatsCards from '@/components/StatsCards'
import dynamic from 'next/dynamic'
import FilterBar, { type Filters } from '@/components/FilterBar'
import RecordsTable from '@/components/RecordsTable'
import type { Stats, RecordsResponse, RentRecord } from '@/lib/types'

const IncomeChart = dynamic(() => import('@/components/IncomeChart'), { ssr: false })
const DEFAULT_FILTERS: Filters = {
  dateFrom: '',
  dateTo: '',
  keyword: '',
  orderNo: '',
  wearLevels: [],
  wearValueMin: '',
  wearValueMax: '',
  orderStatus: '',
}

interface SyncStatus {
  resumable?: boolean
  errors?: string[]
  last_attempt?: string
  sales_at?: string
  last_sync: string | null
  last_added: number | null
}

function formatRelativeTime(isoStr: string): string {
  const diff = Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000)
  if (diff < 60) return `${diff} 秒前`
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  return `${Math.floor(diff / 86400)} 天前`
}

export default function Home() {
  const [expanded, toggleChart] = useState(false)
  const [stats, setStats] = useState<Stats | null>(null)
  const [records, setRecords] = useState<RecordsResponse | null>(null)
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS)
  const [sortKey, setSortKey] = useState('msg_time')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [statsLoading, setStatsLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const syncingRef = useRef(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ last_sync: null, last_added: null })
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addSubmitting, setAddSubmitting] = useState(false)
  const [addForm] = Form.useForm()
  const [chainModalOpen, setChainModalOpen] = useState(false)
  const [chainOrderId, setChainOrderId] = useState('')
  const [chainSyncing, setChainSyncing] = useState(false)
  const [authNote, setAuthNote] = useState('')
  const [failure, setFailure] = useState('')
  const [statError, setStatError] = useState(false)
  const [revision, refresh] = useState(0)
  const loadRecords = useCallback(() => refresh((n) => n + 1), [])
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authToken, setAuthToken] = useState('')
  const [authCookie, setAuthCookie] = useState('')
  const [authSubmitting, setAuthSubmitting] = useState(false)

  const [msgApi, contextHolder] = message.useMessage()

  const loadStats = useCallback(() => {
    setStatsLoading(true)
    fetch('/api/stats')
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data) => {
        setStats(data)
        setStatError(false)
      })
      .catch(() => setStatError(true))
      .finally(() => setStatsLoading(false))
  }, [])

  const loadSyncStatus = useCallback(() => {
    fetch('/api/sync-status')
      .then((r) => r.json())
      .then(setSyncStatus)
      .catch(() => {})
  }, [])

  useEffect(() => {
    loadStats()
    loadSyncStatus()
  }, [loadStats, loadSyncStatus])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setFailure('')
    const params = new URLSearchParams()
    if (filters.dateFrom) params.set('dateFrom', filters.dateFrom)
    if (filters.dateTo) params.set('dateTo', filters.dateTo)
    if (filters.keyword) params.set('keyword', filters.keyword)
    if (filters.orderNo) params.set('orderNo', filters.orderNo)
    if (filters.wearLevels.length) params.set('wearLevel', filters.wearLevels.join(','))
    if (filters.wearValueMin) params.set('wearValueMin', filters.wearValueMin)
    if (filters.wearValueMax) params.set('wearValueMax', filters.wearValueMax)
    if (filters.orderStatus) params.set('orderStatus', filters.orderStatus)
    params.set('sortKey', sortKey)
    params.set('sortDir', sortDir)
    params.set('page', String(page))
    params.set('pageSize', '20')
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/records?' + params, { signal })
        const data = await res.json()
        if (!res.ok) throw Error(data.error || '加载失败')
        if (!signal.aborted) {
          setRecords(data)
          if (page > 1 && data.total <= (page - 1) * 20) setPage(Math.max(1, Math.ceil(data.total / 20)))
        }
      } catch {
        if (!signal.aborted) {
          setRecords(null)
          setFailure('记录查询失败，请重试')
        }
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [filters, sortKey, sortDir, page, revision])

  const handleSync = useCallback(async () => {
    if (syncingRef.current) return
    syncingRef.current = true
    setSyncing(true)
    msgApi.loading({ content: '正在同步数据...', key: 'sync', duration: 0 })
    try {
      while (true) {
        const res = await fetch('/api/sync', { method: 'POST' })
        const data = await res.json()
        if (!data.ok) {
          msgApi.error({ content: '同步未完成，可继续上次进度。' + data.error, key: 'sync', duration: 5 })
          break
        }
        if (!data.more) {
          msgApi.success({ content: data.message, key: 'sync', duration: 4 })
          break
        }
        msgApi.loading({ content: data.message, key: 'sync', duration: 0 })
      }
    } catch (e) {
      msgApi.error({ content: `同步请求失败: ${String(e)}`, key: 'sync', duration: 5 })
    } finally {
      loadStats()
      loadRecords()
      loadSyncStatus()
      setSyncing(false)
      syncingRef.current = false
    }
  }, [msgApi, loadStats, loadRecords, loadSyncStatus])

  const handleChainSync = useCallback(async () => {
    const id = chainOrderId.trim()
    if (!id) {
      msgApi.warning('请输入订单号')
      return
    }
    setChainSyncing(true)
    msgApi.loading({ content: '递归同步中...', key: 'chain', duration: 0 })
    try {
      while (true) {
        const res = await fetch('/api/sync-chain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: id }),
        })
        const data = await res.json()
        if (!data.ok) {
          msgApi.error({ content: '补同步失败。' + data.error, key: 'chain', duration: 5 })
          break
        }
        if (data.more) {
          msgApi.loading({ content: data.message, key: 'chain', duration: 0 })
          continue
        }
        msgApi.success({ content: data.message, key: 'chain', duration: 6 })
        setChainModalOpen(false)
        setChainOrderId('')
        break
      }
    } catch (e) {
      msgApi.error({ content: `请求失败: ${String(e)}`, key: 'chain', duration: 5 })
    } finally {
      loadStats()
      loadRecords()
      setChainSyncing(false)
    }
  }, [chainOrderId, msgApi, loadStats, loadRecords])

  function handleFiltersChange(f: Filters) {
    setFilters(f)
    setPage(1)
  }

  function handleSort(key: string, dir: 'asc' | 'desc') {
    setSortKey(key)
    setSortDir(dir)
    setPage(1)
  }

  const handleAddSubmit = useCallback(async () => {
    try {
      const values = await addForm.validateFields()
      setAddSubmitting(true)
      const income = parseFloat(values.income ?? '0') || 0
      const payload = {
        ...values,
        msg_time: values.msg_time ? dayjs(values.msg_time).format('YYYY-MM-DD HH:mm:ss') : '',
        actual_income: netRent(income),
      }
      const res = await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('新增成功')
        setAddModalOpen(false)
        addForm.resetFields()
        loadStats()
        loadRecords()
      } else {
        msgApi.error(data.error ?? '新增失败')
      }
    } catch {
      msgApi.error('请核对必填字段或网络连接')
    } finally {
      setAddSubmitting(false)
    }
  }, [addForm, msgApi, loadStats, loadRecords])

  const handleEdit = useCallback(
    async (id: number, values: Partial<RentRecord>) => {
      const res = await fetch('/api/records', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...values }),
      })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('修改成功')
        loadStats()
        loadRecords()
      } else {
        msgApi.error(data.error ?? '修改失败')
        throw Error('保存失败')
      }
    },
    [msgApi, loadStats, loadRecords],
  )

  const handleDelete = useCallback(
    async (id: number) => {
      const res = await fetch(`/api/records?id=${id}`, { method: 'DELETE' })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('已忽略，可在已忽略列表恢复')
        loadStats()
        loadRecords()
      } else {
        msgApi.error(data.error ?? '删除失败')
      }
    },
    [msgApi, loadStats, loadRecords],
  )

  const openAuthModal = useCallback(async () => {
    try {
      const res = await fetch('/api/auth-config')
      const data = await res.json()
      if (data.ok) {
        setAuthToken('')
        setAuthCookie('')
        setAuthNote(
          'Token ' +
            (data.hasToken ? '已配置' : '未配置') +
            '，Cookie ' +
            (data.hasCookie ? '已配置' : '未配置') +
            (data.updatedAt ? ' · ' + new Date(data.updatedAt).toLocaleString() : ''),
        )
      }
    } catch {}
    setAuthModalOpen(true)
  }, [])

  const handleAuthSubmit = useCallback(async () => {
    setAuthSubmitting(true)
    try {
      const res = await fetch('/api/auth-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: authToken, cookie: authCookie }),
      })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('凭证已保存，下次同步生效')
        setAuthModalOpen(false)
        setAuthToken('')
        setAuthCookie('')
      } else {
        msgApi.error(data.error ?? '保存失败')
      }
    } catch (e) {
      msgApi.error(`请求失败: ${String(e)}`)
    } finally {
      setAuthSubmitting(false)
    }
  }, [authToken, authCookie, msgApi])

  const handleCopy = useCallback(
    (record: RentRecord) => {
      addForm.setFieldsValue({
        msg_time: record.msg_time ? dayjs(record.msg_time) : null,
        msg_type: record.msg_type,
        order_no: '',
        item_name: record.item_name,
        wear_level: record.wear_level,
        wear_value: record.wear_value,
        income: record.income,
        lease_days: record.lease_days,
        order_status: record.order_status,
      })
      setAddModalOpen(true)
    },
    [addForm],
  )

  return (
    <div style={{ minHeight: '100vh', background: '#10161d', padding: 'clamp(12px, 3vw, 24px)' }}>
      {contextHolder}
      <div style={{ maxWidth: 1400, margin: '0 auto' }}>
        {/* 顶部标题栏 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 8,
          }}
        >
          <Typography.Title
            level={4}
            style={{ margin: 0, color: 'rgba(255,255,255,0.85)', fontSize: 'clamp(15px, 4vw, 20px)' }}
          >
            租金明细
          </Typography.Title>

          <Space size={8} align="center" wrap>
            {/* 上次同步时间 */}
            {syncStatus.last_sync && (
              <Tooltip
                title={`上次同步: ${syncStatus.last_sync}${syncStatus.last_added != null ? `，新增 ${syncStatus.last_added} 条` : ''}`}
              >
                <span style={{ color: '#a8b7c6', fontSize: 12, cursor: 'default' }}>
                  <ClockCircleOutlined style={{ marginRight: 4 }} />
                  {formatRelativeTime(syncStatus.last_sync)}同步
                  {syncStatus.last_added != null && syncStatus.last_added > 0 && (
                    <Badge
                      count={`+${syncStatus.last_added}`}
                      style={{ marginLeft: 6, fontSize: 11, backgroundColor: '#52c41a' }}
                    />
                  )}
                </span>
              </Tooltip>
            )}

            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              共 {stats?.total ?? '...'} 条
            </Typography.Text>

            <Button
              onClick={() => {
                addForm.resetFields()
                setAddModalOpen(true)
              }}
            >
              新增记录
            </Button>
            {/* 手动同步按钮 */}
            <Tooltip title="从悠悠有品拉取最新消息，自动写入数据库">
              <Button
                type="primary"
                icon={<SyncOutlined spin={syncing} />}
                loading={syncing}
                onClick={handleSync}
                size="small"
              >
                {syncStatus.resumable ? '继续同步' : '同步'}
              </Button>
            </Tooltip>

            <Reprice />
            {/* 递归同步按钮 */}
            <Tooltip title="输入订单号，沿转租链路递归同步所有原始订单">
              <Button icon={<ApartmentOutlined />} onClick={() => setChainModalOpen(true)} size="small">
                补同步
              </Button>
            </Tooltip>

            {/* 鉴权凭证按钮 */}
            <Tooltip title="更新登录凭证（Token / Cookie），鉴权失效时使用">
              <Button icon={<KeyOutlined />} onClick={openAuthModal} size="small">
                凭证
              </Button>
            </Tooltip>
          </Space>
        </div>

        {syncStatus.errors?.length ? (
          <details className="warn">
            <summary>上次同步有 {syncStatus.errors.length} 项失败，点击同步可重试</summary>
            {syncStatus.errors.map((e, i) => (
              <div key={i}>{e}</div>
            ))}
          </details>
        ) : null}
        <div className="hint">
          最近成功同步 {syncStatus.last_sync ? new Date(syncStatus.last_sync).toLocaleString() : '暂无'}
          　·　平台卖单{' '}
          {syncStatus.sales_at
            ? new Date(syncStatus.sales_at).toLocaleString()
            : '未同步，打开库存或交易页核对'}
        </div>
        {statError && (
          <div className="warn">
            统计加载失败 <Button onClick={loadStats}>重试</Button>
          </div>
        )}
        <StatsCards
          stats={stats}
          loading={statsLoading || loading}
          filteredActual={records?.filteredActual ?? 0}
          filteredCount={records?.total ?? 0}
        />

        {stats?.trend && (
          <details className="panel" onToggle={(e) => toggleChart(e.currentTarget.open)}>
            <summary>每日收益趋势 · 北京时间</summary>
            {expanded && <IncomeChart trend={stats.trend} />}
          </details>
        )}
        {failure && (
          <div className="warn">
            {failure}
            <Button onClick={loadRecords}>重试</Button>
          </div>
        )}
        {records?.ignored?.length ? (
          <details className="panel">
            <summary>已忽略 {records.ignored.length} 笔</summary>
            {records.ignored.map((no) => (
              <div className="bar" key={no}>
                {no}
                <Button
                  onClick={async () => {
                    try {
                      const r = await fetch('/api/records', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ restore: no }),
                      })
                      if (!r.ok) throw Error()
                      loadRecords()
                      loadStats()
                    } catch {
                      msgApi.error('恢复失败')
                    }
                  }}
                >
                  恢复
                </Button>
              </div>
            ))}
          </details>
        ) : null}

        <FilterBar
          filters={filters}
          onChange={handleFiltersChange}
          onReset={() => {
            setFilters(DEFAULT_FILTERS)
            setPage(1)
          }}
        />

        <RecordsTable
          data={records}
          loading={loading}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={handleSort}
          page={page}
          onPage={setPage}

          onDelete={handleDelete}
          onEdit={handleEdit}
          onCopy={handleCopy}
        />
      </div>

      {/* 手动新增记录弹窗 */}
      <Modal
        title="手动新增记录"
        open={addModalOpen}
        onOk={handleAddSubmit}
        onCancel={() => {
          setAddModalOpen(false)
          addForm.resetFields()
        }}
        confirmLoading={addSubmitting}
        okText="确认新增"
        cancelText="取消"
        width="min(520px, 95vw)"
      >
        <Form form={addForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="msg_time" label="消息时间" rules={[{ required: true, message: '请选择时间' }]}>
            <DatePicker showTime style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="order_no" label="订单号" rules={[{ required: true, message: '请输入订单号' }]}>
            <Input placeholder="请输入订单号" />
          </Form.Item>
          <Form.Item name="item_name" label="饰品名称">
            <Input placeholder="请输入饰品名称" />
          </Form.Item>
          <Form.Item name="wear_level" label="磨损等级">
            <Select
              allowClear
              options={[
                { value: '崭新出厂', label: '崭新出厂' },
                { value: '轻微磨损', label: '轻微磨损' },
                { value: '略有磨损', label: '略有磨损' },
                { value: '久经沙场', label: '久经沙场' },
                { value: '战痕累累', label: '战痕累累' },
              ]}
            />
          </Form.Item>
          <Form.Item name="wear_value" label="磨损值">
            <InputNumber min={0} max={1} step={0.000001} style={{ width: '100%' }} placeholder="0.000000" />
          </Form.Item>
          <Form.Item name="income" label="租金（元）" rules={[{ required: true, message: '请输入租金' }]}>
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} placeholder="0.00" prefix="¥" />
          </Form.Item>
          <Form.Item name="lease_days" label="租用天数">
            <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
          </Form.Item>
          <Form.Item name="order_status" label="订单状态">
            <Input placeholder="如：已完成" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 递归同步弹窗 */}
      <Modal
        title="按订单补同步"
        open={chainModalOpen}
        onOk={handleChainSync}
        onCancel={() => {
          setChainModalOpen(false)
          setChainOrderId('')
        }}
        confirmLoading={chainSyncing}
        okText="开始同步"
        cancelText="取消"
        width="min(420px, 95vw)"
      >
        <div style={{ marginTop: 16 }}>
          <div style={{ marginBottom: 8, color: '#a8b7c6', fontSize: 12 }}>
            沿转租链路核对租金和订单状态，保留历史时间及手工修改。
          </div>
          <Input
            placeholder="请输入起始订单号"
            value={chainOrderId}
            onChange={(e) => setChainOrderId(e.target.value)}
            onPressEnter={handleChainSync}
            autoFocus
          />
        </div>
      </Modal>

      {/* 鉴权凭证弹窗 */}
      <Modal
        title="更新登录凭证"
        open={authModalOpen}
        onOk={handleAuthSubmit}
        onCancel={() => {
          setAuthModalOpen(false)
          setAuthToken('')
          setAuthCookie('')
        }}
        confirmLoading={authSubmitting}
        okText="保存"
        cancelText="取消"
        width="min(520px, 95vw)"
      >
        <div style={{ marginTop: 16 }}>
          <div style={{ marginBottom: 12, color: '#a8b7c6', fontSize: 12 }}>
            {authNote}。留空沿用原凭证，保存后不再回显。
          </div>
          <Form layout="vertical">
            <Form.Item label="Authorization Token" style={{ marginBottom: 12 }}>
              <Input.TextArea
                rows={3}
                placeholder="Bearer eyJ..."
                value={authToken}
                onChange={(e) => setAuthToken(e.target.value)}
                style={{ fontFamily: 'monospace', fontSize: 12 }}
              />
            </Form.Item>
            <Form.Item label="Cookie" style={{ marginBottom: 0 }}>
              <Input.TextArea
                rows={3}
                placeholder="可选，有需要时填写"
                value={authCookie}
                onChange={(e) => setAuthCookie(e.target.value)}
                style={{ fontFamily: 'monospace', fontSize: 12 }}
              />
            </Form.Item>
          </Form>
        </div>
      </Modal>
    </div>
  )
}
