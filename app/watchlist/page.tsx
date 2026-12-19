'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Typography,
  Button,
  Space,
  Spin,
  Tooltip,
  Modal,
  Form,
  Input,
  InputNumber,
  message,
  Popconfirm,
  Select,
  Table,
} from 'antd'
import { ArrowLeftOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Entry, useMobile } from '@/components/Dashboard'
import { useMarket } from '@/components/useMarket'
import { RENT_DAYS } from '@/lib/money'
import Link from 'next/link'
import { type WatchlistItem, watchColumns, calcAnnualized } from '@/components/WatchColumns'

export default function WatchlistPage() {
  const [items, setItems] = useState<WatchlistItem[]>([])
  const [filterText, setFilterText] = useState('')
  const [listLoading, setListLoading] = useState(false)
  const { purchasePrices, avgRents, avgRents7, loading, failures, loadMarket, retry } = useMarket()
  const mobile = useMobile()
  const abortControllerRef = useRef<AbortController | null>(null)

  const [addModalOpen, setAddModalOpen] = useState(false)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<WatchlistItem | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [addForm] = Form.useForm()
  const [editForm] = Form.useForm()

  // templateId search state (used in add modal)
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchResults, setSearchResults] = useState<Array<{ templateId: number; commodityName: string }>>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null)
  const [priceLoading, setPriceLoading] = useState(false)

  const [msgApi, contextHolder] = message.useMessage()

  const loadList = useCallback(async () => {
    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller

    setListLoading(true)
    try {
      const res = await fetch('/api/watchlist', { signal: controller.signal })
      const data = await res.json()
      if (data.ok) {
        setItems(data.items)
        void loadMarket(
          (data.items as WatchlistItem[]).flatMap((r) =>
            r.template_id ? [{ id: r.id, template: r.template_id }] : [],
          ),
        )
      } else {
        msgApi.error(data.error ?? '加载失败')
      }
    } catch (e) {
      if (!controller.signal.aborted) msgApi.error(String(e))
    } finally {
      if (!controller.signal.aborted) setListLoading(false)
    }
  }, [loadMarket, msgApi])

  useEffect(() => {
    loadList()
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [loadList])

  const handleSearch = useCallback(
    async (keyword: string) => {
      if (!keyword.trim()) return
      setSearchLoading(true)
      setSearchResults([])
      setSelectedTemplateId(null)
      try {
        const res = await fetch(`/api/commodity/search?keyword=${encodeURIComponent(keyword.trim())}`)
        const data = await res.json()
        if (data.ok) {
          setSearchResults(data.items)
        } else {
          msgApi.warning('搜索失败，请重试')
        }
      } catch {
        msgApi.warning('搜索请求失败')
      } finally {
        setSearchLoading(false)
      }
    },
    [msgApi],
  )

  const handleAddSubmit = useCallback(async () => {
    try {
      const values = await addForm.validateFields()
      if (
        !selectedTemplateId ||
        !searchResults.some(
          (r) => r.templateId === selectedTemplateId && r.commodityName === values.item_name,
        )
      ) {
        msgApi.warning('请搜索并选择匹配的饰品')
        return
      }
      setSubmitting(true)
      const res = await fetch('/api/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          template_id: selectedTemplateId ?? null,
        }),
      })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('新增成功')
        setAddModalOpen(false)
        addForm.resetFields()
        setSearchResults([])
        setSelectedTemplateId(null)
        loadList()
      } else {
        msgApi.error(data.error ?? '新增失败')
      }
    } catch {
      // validateFields 失败
    } finally {
      setSubmitting(false)
    }
  }, [addForm, selectedTemplateId, searchResults, msgApi, loadList])

  const handleEditOpen = useCallback(
    (item: WatchlistItem) => {
      setEditingItem(item)
      editForm.setFieldsValue({
        item_name: item.item_name,
        wear: item.wear,
        watch_price: item.watch_price,
      })
      setEditModalOpen(true)
    },
    [editForm],
  )

  const handleEditSubmit = useCallback(async () => {
    if (!editingItem) return
    try {
      const values = await editForm.validateFields()
      setSubmitting(true)
      const res = await fetch('/api/watchlist', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editingItem.id, ...values, template_id: editingItem.template_id }),
      })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('修改成功')
        setEditModalOpen(false)
        editForm.resetFields()
        setEditingItem(null)
        loadList()
      } else {
        msgApi.error(data.error ?? '修改失败')
      }
    } catch {
      // validateFields 失败
    } finally {
      setSubmitting(false)
    }
  }, [editingItem, editForm, msgApi, loadList])

  const handleDelete = useCallback(
    async (id: number) => {
      const res = await fetch(`/api/watchlist?id=${id}`, { method: 'DELETE' })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('已删除')
        loadList()
      } else {
        msgApi.error(data.error ?? '删除失败')
      }
    },
    [msgApi, loadList],
  )

  const purchaseLoadedCount = Array.from(purchasePrices.values()).filter(
    (v) => v !== 'loading' && v !== null,
  ).length
  const filtered = items.filter((i) => i.item_name.toLowerCase().includes(filterText.trim().toLowerCase()))
  const show = (n: unknown) =>
    typeof n === 'number' ? '¥' + n.toFixed(2) : n === 'loading' ? '加载中' : '暂无报价'

  const columns = watchColumns({ purchasePrices, avgRents, avgRents7, handleEditOpen, handleDelete })
  return (
    <div style={{ minHeight: '100vh', background: '#10161d', padding: 'clamp(12px, 3vw, 24px)' }}>
      {contextHolder}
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
              关注饰品
            </Typography.Title>
          </Space>

          <Space size={8} align="center">
            {loading && (
              <span style={{ color: '#a8b7c6', fontSize: 12 }}>
                求购价加载中 {purchaseLoadedCount}/{purchasePrices.size}
              </span>
            )}
            <Button
              icon={<PlusOutlined />}
              size="small"
              type="primary"
              onClick={() => {
                addForm.resetFields()
                setSearchResults([])
                setSelectedTemplateId(null)
                setAddModalOpen(true)
              }}
            >
              新增关注
            </Button>
            <Tooltip title="刷新数据及求购价">
              <Button icon={<ReloadOutlined />} size="small" loading={listLoading} onClick={loadList}>
                刷新
              </Button>
            </Tooltip>
          </Space>
        </div>

        <Input
          placeholder="搜索饰品名称"
          allowClear
          style={{ marginBottom: 12, width: 'min(280px, 100%)' }}
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
        <p className="hint">
          已报价 {purchaseLoadedCount} / {purchasePrices.size} 种 · 预计年化按每月出租 {RENT_DAYS} 天、80%
          到手计算，取 7 日和 30 日较低均租，缺一项用另一项。
        </p>
        {failures.length > 0 && (
          <p className="warn">
            {failures.length} 项查询失败 <Button onClick={retry}>重试失败项</Button>
          </p>
        )}
        {mobile && filtered.length ? (
          filtered.map((i) => {
            const price = purchasePrices.get(i.id),
              r7 = avgRents7.get(i.id),
              r30 = avgRents.get(i.id)
            const rent =
              typeof r7 === 'number' && typeof r30 === 'number'
                ? Math.min(r7, r30)
                : typeof r7 === 'number'
                  ? r7
                  : r30
            return (
              <Entry
                key={i.id}
                label={i.item_name}
                value={show(price)}
                note={'关注时 ¥' + i.watch_price.toFixed(2) + ' · ' + i.created_at.slice(0, 10)}
              >
                7 日均租 {show(r7)} · 30 日均租 {show(r30)}
                <br />
                涨跌{' '}
                {typeof price === 'number' && i.watch_price
                  ? ((price / i.watch_price - 1) * 100).toFixed(2) + '%'
                  : '—'}{' '}
                · 年化{' '}
                {typeof rent === 'number' && typeof price === 'number' && price
                  ? calcAnnualized(rent, price).toFixed(2) + '%'
                  : '—'}
                <div className="bar">
                  <Button onClick={() => handleEditOpen(i)}>编辑</Button>
                  <Popconfirm title="删除这条关注？" onConfirm={() => handleDelete(i.id)}>
                    <Button danger>删除</Button>
                  </Popconfirm>
                </div>
              </Entry>
            )
          })
        ) : (
          <Table<WatchlistItem>
            rowKey="id"
            dataSource={filtered}
            columns={columns}
            loading={listLoading}
            scroll={{ x: 'max-content' }}
            pagination={{
              pageSize: 50,
              showSizeChanger: false,
              showTotal: (total) => (
                <span style={{ color: '#a8b7c6', fontSize: 12 }}>共 {total} 条关注记录</span>
              ),
            }}
            locale={{ emptyText: '暂无关注饰品，点击「新增关注」添加' }}
            style={{ background: 'transparent' }}
          />
        )}
      </div>

      {/* 新增弹窗 */}
      <Modal
        title="新增关注饰品"
        open={addModalOpen}
        onOk={handleAddSubmit}
        onCancel={() => {
          setAddModalOpen(false)
          addForm.resetFields()
          setSearchResults([])
          setSelectedTemplateId(null)
          setPriceLoading(false)
        }}
        confirmLoading={submitting}
        okText="确认新增"
        cancelText="取消"
        width="min(520px, 95vw)"
      >
        <Form form={addForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item
            name="item_name"
            label="饰品名称"
            rules={[{ required: true, message: '请输入饰品名称' }]}
          >
            <Input.Search
              placeholder="输入名称后搜索并选择饰品"
              enterButton={searchLoading ? <Spin size="small" /> : '搜索'}
              onChange={() => setSelectedTemplateId(null)}
              onSearch={handleSearch}
              allowClear
            />
          </Form.Item>

          {searchResults.length > 0 && (
            <Form.Item label="匹配结果（选择后自动填入饰品名称）">
              <Select
                placeholder="选择匹配饰品"
                allowClear
                style={{ width: '100%' }}
                onChange={async (val: number) => {
                  if (val == null) {
                    setSelectedTemplateId(null)
                    addForm.setFieldValue('watch_price', undefined)
                    return
                  }
                  const matched = searchResults.find((r) => r.templateId === val)
                  setSelectedTemplateId(val)
                  if (matched) {
                    addForm.setFieldValue('item_name', matched.commodityName)
                  }
                  // 自动获取求购价填入关注时价格
                  setPriceLoading(true)
                  addForm.setFieldValue('watch_price', undefined)
                  try {
                    const r = await fetch(`/api/commodity/purchase-price?templateId=${val}`)
                    const d = await r.json()
                    if (d.purchasePrice != null) {
                      addForm.setFieldValue('watch_price', d.purchasePrice)
                    }
                  } catch {
                    /* 失败不影响新增 */
                  } finally {
                    setPriceLoading(false)
                  }
                }}
                value={selectedTemplateId ?? undefined}
                options={searchResults.map((r) => ({
                  value: r.templateId,
                  label: `${r.commodityName}（ID: ${r.templateId}）`,
                }))}
              />
              {selectedTemplateId && (
                <div style={{ marginTop: 4, fontSize: 12, color: '#a8b7c6' }}>
                  templateId: {selectedTemplateId}
                </div>
              )}
            </Form.Item>
          )}

          <Form.Item name="wear" label="磨损">
            <Select
              allowClear
              placeholder="请选择磨损等级"
              options={[
                { value: '崭新出厂', label: '崭新出厂' },
                { value: '略有磨损', label: '略有磨损' },
                { value: '久经沙场', label: '久经沙场' },
                { value: '破损不堪', label: '破损不堪' },
                { value: '战痕累累', label: '战痕累累' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="watch_price"
            label={
              <span>
                关注时价格（元）
                {priceLoading && <Spin size="small" style={{ marginLeft: 8 }} />}
              </span>
            }
            rules={[{ required: true, message: '请输入价格' }]}
          >
            <InputNumber
              min={0}
              step={0.01}
              style={{ width: '100%' }}
              placeholder={priceLoading ? '获取求购价中…' : '0.00'}
              prefix="¥"
              disabled={priceLoading}
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* 编辑弹窗 */}
      <Modal
        title="编辑关注饰品"
        open={editModalOpen}
        onOk={handleEditSubmit}
        onCancel={() => {
          setEditModalOpen(false)
          editForm.resetFields()
          setEditingItem(null)
        }}
        confirmLoading={submitting}
        okText="保存修改"
        cancelText="取消"
        width="min(480px, 95vw)"
      >
        <p className="hint">关注记录绑定原模板。更换饰品或磨损请新增关注，以保留原价格。</p>
        <Form form={editForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item
            name="item_name"
            label="饰品名称"
            rules={[{ required: true, message: '请输入饰品名称' }]}
          >
            <Input readOnly />
          </Form.Item>
          <Form.Item name="wear" label="磨损">
            <Select
              disabled
              placeholder="请选择磨损等级"
              options={[
                { value: '崭新出厂', label: '崭新出厂' },
                { value: '略有磨损', label: '略有磨损' },
                { value: '久经沙场', label: '久经沙场' },
                { value: '破损不堪', label: '破损不堪' },
                { value: '战痕累累', label: '战痕累累' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="watch_price"
            label="关注时价格（元）"
            rules={[{ required: true, message: '请输入价格' }]}
          >
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} placeholder="0.00" prefix="¥" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
