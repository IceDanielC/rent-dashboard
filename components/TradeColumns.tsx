import React from 'react'
import { Button, Space, Select, Tag, Tooltip } from 'antd'
import { ReloadOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'
import Image from 'next/image'
import { Money } from './Dashboard'
import type { ColumnsType } from 'antd/es/table'
import {
  type BuyOrder,
  type SellRow,
  type DbManualSellOrder,
  fen2yuan,
  formatTs,
  manualProfit,
} from '@/lib/trades'
function CommodityCell({
  name,
  iconUrl,
  typeName,
  rarityName,
  rarityColor,
}: {
  name: string
  iconUrl: string
  typeName: string
  rarityName: string
  rarityColor: string
}) {
  return (
    <Space size={8} align="center">
      {iconUrl && (
        <Image
          unoptimized
          width={36}
          height={36}
          src={iconUrl}
          alt=""
          style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 4, flexShrink: 0 }}
        />
      )}
      <div style={{ minWidth: 0 }}>
        <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, lineHeight: '18px' }}>{name}</div>
        <div style={{ color: '#a8b7c6', fontSize: 12 }}>
          {typeName}
          {rarityName && (
            <Tag
              style={{
                marginLeft: 4,
                fontSize: 11,
                padding: '0 4px',
                lineHeight: '16px',
                border: 'none',
                color: `#${rarityColor || 'aaa'}`,
                background: `#${rarityColor || 'aaa'}22`,
              }}
            >
              {rarityName}
            </Tag>
          )}
        </div>
      </div>
    </Space>
  )
}

export function PageToolbar({
  count,
  totalAmount,
  pageSize,
  page,
  hasMore,
  loading,
  onPageSizeChange,
  onRefresh,
  onPrev,
  onNext,
  amountLabel = '合计',
  amountColor = '#52c41a',
  extra,
}: {
  count: number
  totalAmount: number
  pageSize: number
  page: number
  hasMore: boolean
  loading: boolean
  onPageSizeChange: (v: number) => void
  onRefresh: () => void
  onPrev: () => void
  onNext: () => void
  amountLabel?: string
  amountColor?: string
  extra?: React.ReactNode
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 12,
      }}
    >
      <Space size={16}>
        <span style={{ color: '#a8b7c6', fontSize: 13 }}>
          本页 <strong style={{ color: 'rgba(255,255,255,0.85)' }}>{count}</strong> 条
        </span>
        <span style={{ color: '#a8b7c6', fontSize: 13 }}>
          {amountLabel} <strong style={{ color: amountColor }}>¥{fen2yuan(totalAmount)}</strong>
        </span>
        {extra}
      </Space>
      <Space size={6}>
        <Select
          size="small"
          value={pageSize}
          style={{ width: 90 }}
          options={[
            { value: 20, label: '20 条/页' },
            { value: 50, label: '50 条/页' },
            { value: 100, label: '100 条/页' },
          ]}
          onChange={onPageSizeChange}
        />
        <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={onRefresh}>
          刷新
        </Button>
        <Button
          size="small"
          aria-label="上一页"
          icon={<LeftOutlined />}
          disabled={page <= 1 || loading}
          onClick={onPrev}
        />
        <span style={{ color: '#a8b7c6', fontSize: 13, padding: '0 4px' }}>第 {page} 页</span>
        <Button
          size="small"
          aria-label="下一页"
          icon={<RightOutlined />}
          disabled={!hasMore || loading}
          onClick={onNext}
        />
      </Space>
    </div>
  )
}

export function tradeColumns(
  profit: (r: SellRow) => number | null,
  costButton: (r: SellRow) => React.ReactNode,
  manualActions: (r: DbManualSellOrder) => React.ReactNode,
) {
  // ── 列定义 ──
  const buyColumns: ColumnsType<BuyOrder> = [
    {
      title: '饰品',
      key: 'commodity',
      width: 280,
      ellipsis: true,
      render: (_, r) => (
        <CommodityCell
          name={r.productDetail?.commodityName ?? ''}
          iconUrl={r.productDetail?.iconUrl ?? ''}
          typeName={r.productDetail?.typeName ?? ''}
          rarityName={r.productDetail?.rarityName ?? ''}
          rarityColor={r.productDetail?.rarityColor ?? ''}
        />
      ),
    },
    {
      title: '磨损',
      key: 'wear',
      width: 140,
      render: (_, r) => (
        <div>
          <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13 }}>
            {r.productDetail?.exteriorName || '—'}
          </div>
          {r.productDetail?.abrade && r.productDetail.abrade !== '0' && (
            <div style={{ color: '#9fb3c6', fontSize: 11 }}>{r.productDetail.abrade}</div>
          )}
        </div>
      ),
    },
    {
      title: '购买价',
      dataIndex: 'totalAmount',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.totalAmount - b.totalAmount,
      render: (val: number) => <span style={{ color: '#ff4d4f', fontWeight: 500 }}>¥{fen2yuan(val)}</span>,
    },
    {
      title: '成交时间',
      dataIndex: 'finishOrderTime',
      width: 140,
      sorter: (a, b) => (a.finishOrderTime ?? 0) - (b.finishOrderTime ?? 0),
      defaultSortOrder: 'descend',
      render: (val: number) => <span style={{ color: '#a8b7c6', fontSize: 12 }}>{formatTs(val)}</span>,
    },
    {
      title: '卖家',
      dataIndex: 'sellerUserName',
      width: 130,
      ellipsis: true,
      render: (val: string) => (
        <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12 }}>{val || '—'}</span>
      ),
    },
    {
      title: '订单号',
      dataIndex: 'orderNo',
      width: 180,
      ellipsis: true,
      render: (val: string) => (
        <Tooltip title={val}>
          <span style={{ color: '#9fb3c6', fontSize: 11, fontFamily: 'monospace' }}>{val}</span>
        </Tooltip>
      ),
    },
  ]

  const sellColumns: ColumnsType<SellRow> = [
    {
      title: '饰品',
      key: 'commodity',
      width: 280,
      ellipsis: true,
      render: (_, r) => (
        <Space size={8} align="center">
          {r.iconUrl && (
            <Image
              unoptimized
              width={36}
              height={36}
              src={r.iconUrl}
              alt=""
              style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 4, flexShrink: 0 }}
            />
          )}
          <div style={{ minWidth: 0 }}>
            <Space size={4}>
              <span style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>{r.commodityName}</span>
              {r.isManual && (
                <Tag color="blue" style={{ fontSize: 10, padding: '0 4px', lineHeight: '16px' }}>
                  手动
                </Tag>
              )}
            </Space>
            {r.exteriorName && <div style={{ color: '#a8b7c6', fontSize: 12 }}>{r.exteriorName}</div>}
          </div>
        </Space>
      ),
    },
    {
      title: '磨损',
      key: 'wear',
      width: 120,
      render: (_, r) =>
        r.abrade ? <span style={{ color: '#9fb3c6', fontSize: 11 }}>{r.abrade}</span> : null,
    },
    {
      title: '出售价',
      key: 'sellAmount',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.sellAmountFen - b.sellAmountFen,
      render: (_, r) => (
        <span style={{ color: '#52c41a', fontWeight: 500 }}>¥{fen2yuan(r.sellAmountFen)}</span>
      ),
    },
    {
      title: '成交时间',
      key: 'finishTime',
      width: 140,
      sorter: (a, b) => a.finishOrderTime - b.finishOrderTime,
      defaultSortOrder: 'descend',
      render: (_, r) => <span style={{ color: '#a8b7c6', fontSize: 12 }}>{formatTs(r.finishOrderTime)}</span>,
    },
    {
      title: '买家',
      key: 'buyer',
      width: 130,
      ellipsis: true,
      render: (_, r) => (
        <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12 }}>{r.buyerUserName || '—'}</span>
      ),
    },
    {
      title: '收益 / 成本',
      key: 'profit',
      align: 'right',
      width: 205,
      sorter: (a, b) => (profit(a) ?? 0) - (profit(b) ?? 0),
      render: (_, r) => (
        <>
          <Money value={profit(r)} />
          {costButton(r)}
        </>
      ),
    },
  ]

  const manualColumns: ColumnsType<DbManualSellOrder> = [
    {
      title: '饰品',
      key: 'commodity',
      width: 240,
      ellipsis: true,
      render: (_, r) => (
        <div>
          <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>{r.commodity_name}</div>
          {r.exterior_name && <div style={{ color: '#a8b7c6', fontSize: 12 }}>{r.exterior_name}</div>}
        </div>
      ),
    },
    {
      title: '磨损值',
      dataIndex: 'abrade',
      width: 120,
      render: (val: string) =>
        val ? (
          <span style={{ color: '#9fb3c6', fontSize: 11 }}>{val}</span>
        ) : (
          <span style={{ color: 'rgba(255,255,255,0.2)' }}>—</span>
        ),
    },
    {
      title: '出售价',
      dataIndex: 'sell_price_fen',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.sell_price_fen - b.sell_price_fen,
      render: (val: number) => <span style={{ color: '#52c41a', fontWeight: 500 }}>¥{fen2yuan(val)}</span>,
    },
    {
      title: '购入价',
      dataIndex: 'buy_price_fen',
      width: 100,
      align: 'right',
      render: (val: number, r) => (r.cost_known ? '¥' + fen2yuan(val) : '待补成本'),
    },
    {
      title: '收益',
      key: 'profit',
      width: 100,
      align: 'right',
      sorter: (a, b) => (manualProfit(a) ?? 0) - (manualProfit(b) ?? 0),
      render: (_, r) => <Money value={manualProfit(r)} />,
    },
    {
      title: '成交时间',
      dataIndex: 'finish_time',
      width: 140,
      sorter: (a, b) => a.finish_time - b.finish_time,
      defaultSortOrder: 'descend',
      render: (val: number) => <span style={{ color: '#a8b7c6', fontSize: 12 }}>{formatTs(val)}</span>,
    },
    {
      title: '操作',
      key: 'action',
      width: 135,
      render: (_, r) => manualActions(r),
    },
  ]

  return { buyColumns, sellColumns, manualColumns }
}
