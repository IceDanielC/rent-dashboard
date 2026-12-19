import { RENT_DAYS } from '@/lib/money'
import { EditOutlined, DeleteOutlined } from '@ant-design/icons'
import { Button, Spin, Tooltip, Popconfirm, Space } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { useMarket } from './useMarket'
export interface WatchlistItem {
  id: number
  item_name: string
  wear: string
  watch_price: number
  watch_rent: number
  template_id: number | null
  created_at: string
}

export function calcAnnualized(rent: number, currentPrice: number): number {
  return ((rent * RENT_DAYS * 0.8 * 12) / currentPrice) * 100
}

type Inputs = Pick<ReturnType<typeof useMarket>, 'purchasePrices' | 'avgRents' | 'avgRents7'> & {
  handleEditOpen: (i: WatchlistItem) => void
  handleDelete: (id: number) => Promise<void>
}
export function watchColumns({ purchasePrices, avgRents, avgRents7, handleEditOpen, handleDelete }: Inputs) {
  const columns: ColumnsType<WatchlistItem> = [
    {
      title: '饰品名称',
      dataIndex: 'item_name',
      ellipsis: true,
      width: 280,
      fixed: 'left',
      render: (val: string) => {
        const url = `https://www.steamdt.com/mkt?search=${encodeURIComponent(val)}`
        return (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, textDecoration: 'none' }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--sky)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255,255,255,0.85)')}
          >
            {val}
          </a>
        )
      },
    },
    {
      title: '磨损',
      dataIndex: 'wear',
      width: 100,
      render: (val: string) => (
        <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 13 }}>{val || '—'}</span>
      ),
    },
    {
      title: '关注时价格',
      dataIndex: 'watch_price',
      width: 120,
      align: 'right',
      sorter: (a, b) => a.watch_price - b.watch_price,
      render: (val: number) => <span style={{ color: 'var(--mint)', fontWeight: 500 }}>¥{val.toFixed(2)}</span>,
    },
    {
      title: '近30日均租',
      key: 'avg_rent',
      width: 120,
      align: 'right',
      sorter: (a, b) => {
        const ra = avgRents.get(a.id)
        const rb = avgRents.get(b.id)
        return (typeof ra === 'number' ? ra : 0) - (typeof rb === 'number' ? rb : 0)
      },
      render: (_, record) => {
        if (record.template_id == null) {
          return <span style={{ color: '#94a6b8' }}>无 templateId</span>
        }
        const rent = avgRents.get(record.id)
        if (rent === 'loading') return <Spin size="small" />
        if (rent == null) return <span style={{ color: '#94a6b8' }}>—</span>
        return <span style={{ color: 'var(--sky)', fontWeight: 500 }}>¥{rent.toFixed(2)}</span>
      },
    },
    {
      title: '近7日均租',
      key: 'avg_rent7',
      width: 120,
      align: 'right',
      sorter: (a, b) => {
        const ra = avgRents7.get(a.id)
        const rb = avgRents7.get(b.id)
        return (typeof ra === 'number' ? ra : 0) - (typeof rb === 'number' ? rb : 0)
      },
      render: (_, record) => {
        if (record.template_id == null) {
          return <span style={{ color: '#94a6b8' }}>无 templateId</span>
        }
        const rent = avgRents7.get(record.id)
        if (rent === 'loading') return <Spin size="small" />
        if (rent == null) return <span style={{ color: '#94a6b8' }}>—</span>
        return <span style={{ color: 'var(--sky)', fontWeight: 500 }}>¥{rent.toFixed(2)}</span>
      },
    },
    {
      title: '目前价格(求购)',
      key: 'current_price',
      width: 140,
      align: 'right',
      sorter: (a, b) => {
        const pa = purchasePrices.get(a.id)
        const pb = purchasePrices.get(b.id)
        return (typeof pa === 'number' ? pa : 0) - (typeof pb === 'number' ? pb : 0)
      },
      render: (_, record) => {
        if (record.template_id == null) {
          return <span style={{ color: '#94a6b8' }}>无 templateId</span>
        }
        const price = purchasePrices.get(record.id)
        if (price === 'loading') return <Spin size="small" />
        if (price == null) return <span style={{ color: '#94a6b8' }}>—</span>
        return <span style={{ color: 'var(--violet)', fontWeight: 500 }}>¥{price.toFixed(2)}</span>
      },
    },
    {
      title: '涨跌率',
      key: 'change_rate',
      width: 110,
      align: 'right',
      sorter: (a, b) => {
        const pa = purchasePrices.get(a.id)
        const pb = purchasePrices.get(b.id)
        const ra =
          typeof pa === 'number' && a.watch_price > 0 ? ((pa - a.watch_price) / a.watch_price) * 100 : 0
        const rb =
          typeof pb === 'number' && b.watch_price > 0 ? ((pb - b.watch_price) / b.watch_price) * 100 : 0
        return ra - rb
      },
      render: (_, record) => {
        const price = purchasePrices.get(record.id)
        if (record.template_id == null || price === 'loading') {
          return <span style={{ color: '#94a6b8' }}>—</span>
        }
        if (price == null || record.watch_price <= 0) {
          return <span style={{ color: '#94a6b8' }}>—</span>
        }
        const rate = ((price - record.watch_price) / record.watch_price) * 100
        const color = rate > 0 ? 'var(--mint)' : rate < 0 ? 'var(--coral)' : '#a8b7c6'
        return (
          <span style={{ color, fontWeight: 500 }}>
            {rate > 0 ? '+' : ''}
            {rate.toFixed(2)}%
          </span>
        )
      },
    },
    {
      title: '年化',
      key: 'annualized',
      width: 110,
      align: 'right',
      sorter: (a, b) => {
        const pa = purchasePrices.get(a.id)
        const pb = purchasePrices.get(b.id)
        const rentA = (() => {
          const r30 = avgRents.get(a.id)
          const r7 = avgRents7.get(a.id)
          return typeof r30 === 'number' && typeof r7 === 'number'
            ? Math.min(r30, r7)
            : typeof r30 === 'number'
              ? r30
              : typeof r7 === 'number'
                ? r7
                : 0
        })()
        const rentB = (() => {
          const r30 = avgRents.get(b.id)
          const r7 = avgRents7.get(b.id)
          return typeof r30 === 'number' && typeof r7 === 'number'
            ? Math.min(r30, r7)
            : typeof r30 === 'number'
              ? r30
              : typeof r7 === 'number'
                ? r7
                : 0
        })()
        const va = typeof pa === 'number' && pa > 0 ? calcAnnualized(rentA, pa) : 0
        const vb = typeof pb === 'number' && pb > 0 ? calcAnnualized(rentB, pb) : 0
        return va - vb
      },
      render: (_, record) => {
        const price = purchasePrices.get(record.id)
        if (record.template_id == null || price === 'loading') {
          return <span style={{ color: '#94a6b8' }}>—</span>
        }
        if (price == null || price <= 0) {
          return <span style={{ color: '#94a6b8' }}>—</span>
        }
        const r30 = avgRents.get(record.id)
        const r7 = avgRents7.get(record.id)
        if (r30 === 'loading' || r7 === 'loading') return <Spin size="small" />
        const rent =
          typeof r30 === 'number' && typeof r7 === 'number'
            ? Math.min(r30, r7)
            : typeof r30 === 'number'
              ? r30
              : typeof r7 === 'number'
                ? r7
                : null
        if (rent == null) return <span style={{ color: '#94a6b8' }}>—</span>
        const val = calcAnnualized(rent, price)
        const color = val >= 10 ? 'var(--mint)' : val >= 5 ? 'var(--orange)' : 'rgba(255,255,255,0.65)'
        return <span style={{ color, fontWeight: 500 }}>{val.toFixed(2)}%</span>
      },
    },
    {
      title: '关注日期',
      dataIndex: 'created_at',
      width: 110,
      render: (val: string) => (
        <span style={{ color: '#a8b7c6', fontSize: 12 }}>{val ? val.slice(0, 10) : '—'}</span>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 100,
      align: 'center',
      render: (_, record) => (
        <Space size={4}>
          <Tooltip title="编辑">
            <Button
              type="text"
              size="small"
              aria-label="编辑关注"
              icon={<EditOutlined />}
              style={{ color: '#a8b7c6' }}
              onClick={() => handleEditOpen(record)}
            />
          </Tooltip>
          <Popconfirm
            title="确认删除此条记录？"
            onConfirm={() => handleDelete(record.id)}
            okText="删除"
            cancelText="取消"
          >
            <Tooltip title="删除">
              <Button type="text" size="small" danger aria-label="删除关注" icon={<DeleteOutlined />} />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return columns
}
