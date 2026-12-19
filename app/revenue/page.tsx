'use client'
import { useState, useEffect, useCallback } from 'react'
import {
  Typography,
  Button,
  Space,
  Modal,
  Form,
  Input,
  InputNumber,
  DatePicker,
  Popconfirm,
  message,
} from 'antd'
import {
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  ArrowLeftOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { ProTable } from '@ant-design/pro-components'
import type { ProColumns } from '@ant-design/pro-components'
import { Entry, Metrics, Money, useMobile } from '@/components/Dashboard'
import { fen } from '@/lib/money'
import Link from 'next/link'
import dayjs from 'dayjs'

interface Asset {
  id: number
  item_name: string
  wear_value: number
  buy_time: string
  sell_time: string | null
  needs_review: boolean
  review_reason?: string
  suggested_name?: string
  review_amount?: number
  buy_price: number
  sell_price: number
  rent_income: number
}

function realized(r: Asset) {
  if (!r.sell_time || !r.sell_price || r.needs_review) return null
  return (fen(r.sell_price) + fen(r.rent_income) - fen(r.buy_price)) / 100
}
function ratio(r: Asset, annual = false) {
  const profit = realized(r)
  if (profit == null || !r.sell_time || !r.buy_price) return null
  const days = Math.max(1, (Date.parse(r.sell_time) - Date.parse(r.buy_time)) / 86400000)
  return ((profit * 100) / r.buy_price) * (annual ? 365 / days : 1)
}
export default function RevenuePage() {
  const mobile = useMobile()
  const [assets, setAssets] = useState<Asset[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [form] = Form.useForm()
  const [msgApi, contextHolder] = message.useMessage()

  const loadAssets = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/assets')
      const data = await res.json()
      if (data.ok) setAssets(data.assets)
      else msgApi.error(data.error ?? '加载失败')
    } catch {
      msgApi.error('无法加载登记记录，请重试')
    } finally {
      setLoading(false)
    }
  }, [msgApi])

  useEffect(() => {
    loadAssets()
  }, [loadAssets])

  const handleSubmit = useCallback(async () => {
    try {
      const values = await form.validateFields()
      setSubmitting(true)
      const payload = {
        ...values,
        buy_time: dayjs(values.buy_time).format('YYYY-MM-DD'),
        sell_time: values.sell_time ? dayjs(values.sell_time).format('YYYY-MM-DD') : undefined,
        wear_value: values.wear_value ?? 0,
      }

      if (
        values.sell_price > 0 !== !!values.sell_time ||
        (payload.sell_time && payload.sell_time < payload.buy_time)
      ) {
        msgApi.error('已售请同时填写净到手和出售时间，日期不能早于购买日')
        return
      }
      if (editingAsset) {
        // 编辑模式
        const res = await fetch('/api/assets', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, id: editingAsset.id }),
        })
        const data = await res.json()
        if (data.ok) {
          msgApi.success('修改成功')
          setModalOpen(false)
          setEditingAsset(null)
          form.resetFields()
          loadAssets()
        } else {
          msgApi.error(data.error ?? '修改失败')
        }
      } else {
        // 新增模式
        const res = await fetch('/api/assets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = await res.json()
        if (data.ok) {
          msgApi.success('添加成功')
          setModalOpen(false)
          form.resetFields()
          loadAssets()
        } else {
          msgApi.error(data.error ?? '添加失败')
        }
      }
    } catch {
      msgApi.error('请检查表单和网络，尚未确认保存')
    } finally {
      setSubmitting(false)
    }
  }, [form, msgApi, loadAssets, editingAsset])

  const handleEdit = useCallback(
    (record: Asset) => {
      setEditingAsset(record)
      form.setFieldsValue({
        item_name: record.item_name,
        wear_value: record.wear_value,
        buy_time: record.buy_time ? dayjs(record.buy_time) : null,
        sell_time: record.sell_time ? dayjs(record.sell_time) : null,
        buy_price: record.buy_price,
        sell_price: record.sell_price,
      })
      setModalOpen(true)
    },
    [form],
  )

  const handleDelete = useCallback(
    async (id: number) => {
      const res = await fetch(`/api/assets?id=${id}`, { method: 'DELETE' })
      const data = await res.json()
      if (data.ok) {
        msgApi.success('已删除')
        loadAssets()
      } else {
        msgApi.error(data.error ?? '删除失败')
      }
    },
    [msgApi, loadAssets],
  )

  const totalBuy = assets.reduce((s, a) => s + a.buy_price, 0)
  const totalRent = assets.reduce((s, a) => s + a.rent_income, 0)
  const sold = assets.filter((r) => realized(r) != null)
  const totalProfit = sold.reduce((s, r) => s + fen(realized(r)!), 0) / 100
  const pct = (r: Asset, annual = false) => {
    const n = ratio(r, annual)
    return n == null ? '—' : n.toFixed(2) + '%'
  }
  const columns: ProColumns<Asset>[] = [
    {
      title: '饰品名称',
      dataIndex: 'item_name',
      ellipsis: true,
      width: 280,
    },
    {
      title: '磨损值',
      dataIndex: 'wear_value',
      width: 110,
      align: 'right',
      render: (_, r) => (
        <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#a8b7c6' }}>
          {r.wear_value.toFixed(6)}
        </span>
      ),
    },
    {
      title: '购买时间',
      dataIndex: 'buy_time',
      width: 120,
      sorter: (a, b) => a.buy_time.localeCompare(b.buy_time),
      render: (_, r) => <span style={{ color: '#a8b7c6', fontSize: 12 }}>{r.buy_time}</span>,
    },
    {
      title: '出售时间',
      dataIndex: 'sell_time',
      width: 120,
      sorter: (a, b) => (a.sell_time || '').localeCompare(b.sell_time || ''),
      render: (_, r) => <span style={{ color: '#a8b7c6', fontSize: 12 }}>{r.sell_time || '在手'}</span>,
    },
    {
      title: '购买金额',
      dataIndex: 'buy_price',
      width: 120,
      align: 'right',
      sorter: (a, b) => a.buy_price - b.buy_price,
      render: (_, r) => <span style={{ color: '#ff4d4f', fontWeight: 500 }}>¥{r.buy_price.toFixed(2)}</span>,
    },
    {
      title: '出售净到手',
      dataIndex: 'sell_price',
      width: 120,
      align: 'right',
      sorter: (a, b) => a.sell_price - b.sell_price,
      render: (_, r) =>
        r.sell_price > 0 ? (
          <span style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 500 }}>¥{r.sell_price.toFixed(2)}</span>
        ) : (
          <span style={{ color: '#94a6b8' }}>—</span>
        ),
    },
    {
      title: '出租收益',
      dataIndex: 'rent_income',
      width: 120,
      align: 'right',
      sorter: (a, b) => a.rent_income - b.rent_income,
      render: (_, r) => (
        <span style={{ color: '#52c41a', fontWeight: 500 }}>¥{r.rent_income.toFixed(2)}</span>
      ),
    },
    {
      title: '已实现收益',
      key: 'profit',
      width: 130,
      align: 'right',
      sorter: (a, b) => (realized(a) ?? 0) - (realized(b) ?? 0),
      render: (_, r) => (r.needs_review ? '待核对' : r.sell_time ? <Money value={realized(r)} /> : '在手'),
    },
    {
      title: '收益率',
      key: 'rate',
      align: 'right',
      sorter: (a, b) => (ratio(a) ?? 0) - (ratio(b) ?? 0),
      render: (_, r) => pct(r),
    },
    {
      title: '年化',
      key: 'annualized',
      align: 'right',
      sorter: (a, b) => (ratio(a, true) ?? 0) - (ratio(b, true) ?? 0),
      render: (_, r) => pct(r, true),
    },
    {
      title: '操作',
      dataIndex: 'action',
      width: 100,
      fixed: 'right',
      render: (_, r) => (
        <Space size={4}>
          <Button
            type="text"
            aria-label="编辑登记"
            icon={<EditOutlined />}
            size="small"
            style={{ color: '#a8b7c6' }}
            onClick={() => handleEdit(r)}
          />
          <Popconfirm
            title="确认删除这条记录？"
            onConfirm={() => handleDelete(r.id)}
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Button type="text" danger aria-label="删除登记" icon={<DeleteOutlined />} size="small" />
          </Popconfirm>
        </Space>
      ),
    },
  ]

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
              持有与售出
            </Typography.Title>
          </Space>
          <Space size={8}>
            <Button icon={<ReloadOutlined />} size="small" onClick={loadAssets} loading={loading}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} size="small" onClick={() => setModalOpen(true)}>
              添加饰品
            </Button>
          </Space>
        </div>

        <Metrics
          rows={[
            [
              '已实现收益',
              sold.length ? <Money value={totalProfit} /> : '—',
              '计入 ' + sold.length + ' 件已售',
            ],
            [
              '登记在手',
              assets.filter((a) => !a.sell_time).length + ' 件',
              '共登记 ' + assets.length + ' 件',
            ],
            ['登记购入金额', '¥' + totalBuy.toFixed(2)],
            ['出售净到手', '¥' + assets.reduce((s, a) => s + a.sell_price, 0).toFixed(2)],
            ['已匹配租金', '¥' + totalRent.toFixed(2)],
          ]}
        />
        <p className="hint">
          手工登记 · 已实现收益按实际出售净到手加持有期租金减购入成本。未售、归属冲突不计入。待核对{' '}
          {assets.filter((a) => a.needs_review).length} 件。
        </p>
        {assets.some((a) => a.needs_review) && (
          <details className="panel">
            <summary>查看待核对原因</summary>
            {assets
              .filter((a) => a.needs_review)
              .map((a) => (
                <div key={a.id} className="bar">
                  <span>
                    {a.item_name}
                    <small className="hint">
                      {a.review_reason} · 涉及租金 ¥{(a.review_amount ?? 0).toFixed(2)}
                    </small>
                  </span>
                  <Button onClick={() => handleEdit(a)}>核对登记</Button>
                </div>
              ))}
          </details>
        )}
        {mobile && assets.length ? (
          assets.map((a) => (
            <Entry
              key={a.id}
              label={a.item_name}
              value={a.needs_review ? '待核对' : a.sell_time ? <Money value={realized(a)} /> : '在手'}
              note={
                (a.needs_review ? '租金待核对' : '租金 ¥' + a.rent_income.toFixed(2)) +
                ' · 磨损 ' +
                a.wear_value
              }
            >
              {a.buy_time} 购入 ¥{a.buy_price.toFixed(2)}
              <br />
              {a.sell_time && (
                <>
                  {a.sell_time} 净到手 ¥{a.sell_price.toFixed(2)}
                  <br />
                  收益率 {pct(a)} · 年化 {pct(a, true)}
                </>
              )}
              <div className="bar">
                <Button onClick={() => handleEdit(a)}>编辑</Button>
                <Popconfirm title="删除登记？" onConfirm={() => handleDelete(a.id)}>
                  <Button danger>删除</Button>
                </Popconfirm>
              </div>
            </Entry>
          ))
        ) : (
          <ProTable<Asset>
            rowKey="id"
            dataSource={assets}
            columns={columns}
            loading={loading}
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
                  共 {total} 件 &nbsp;|&nbsp; 总购买{' '}
                  <span style={{ color: '#ff4d4f' }}>¥{totalBuy.toFixed(2)}</span>
                  &nbsp;|&nbsp; 总出租 <span style={{ color: '#52c41a' }}>¥{totalRent.toFixed(2)}</span>
                  &nbsp;|&nbsp; 已实现收益{' '}
                  <span style={{ color: totalProfit >= 0 ? '#52c41a' : '#ff4d4f' }}>
                    {totalProfit > 0 ? '+' : ''}¥{totalProfit.toFixed(2)}
                  </span>
                </span>
              ),
            }}
            locale={{ emptyText: '暂无数据，点击「添加饰品」开始记录' }}
          />
        )}
      </div>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editingAsset ? '编辑饰品' : '添加饰品'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => {
          setModalOpen(false)
          setEditingAsset(null)
          form.resetFields()
        }}
        confirmLoading={submitting}
        okText={editingAsset ? '保存修改' : '确认添加'}
        cancelText="取消"
        width="min(460px, 95vw)"
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          {editingAsset?.suggested_name && (
            <div className="panel">
              <p className="hint">租单名称与登记外观不同。请核对后再保存，只会更新当前表单中的名称。</p>
              <div>{editingAsset.suggested_name}</div>
              <Button onClick={() => form.setFieldValue('item_name', editingAsset.suggested_name)}>
                采用租单名称
              </Button>
            </div>
          )}
          <Form.Item
            name="item_name"
            label="饰品名称"
            rules={[{ required: true, message: '请输入饰品名称' }]}
          >
            <Input placeholder="如：爪子刀（★） | 狩猎网格 (久经沙场)" />
          </Form.Item>
          <Form.Item
            name="wear_value"
            label="磨损值"
            tooltip="按饰品、磨损与持有时间匹配。建议填写完整精度。"
            rules={[{ required: true, message: '请输入磨损值' }]}
          >
            <InputNumber
              min={0}
              max={1}
              step={0.000001}
              style={{ width: '100%' }}
              placeholder="如：0.234567"
              stringMode
            />
          </Form.Item>
          <Form.Item name="buy_time" label="购买时间" rules={[{ required: true, message: '请选择购买时间' }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="buy_price"
            label="购买金额"
            rules={[{ required: true, message: '请输入购买金额' }]}
          >
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} placeholder="0.00" prefix="¥" />
          </Form.Item>
          <Form.Item name="sell_price" label="出售净到手（已扣费）" tooltip="未出售请留空">
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} placeholder="0.00" prefix="¥" />
          </Form.Item>
          <Form.Item name="sell_time" label="出售时间" tooltip="未出售请留空">
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
