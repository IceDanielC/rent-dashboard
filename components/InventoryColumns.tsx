import type { ProColumns } from '@ant-design/pro-components'
import { Spin, Tag, Tooltip } from 'antd'
import { type CommodityItem, type HeldRent, inventoryProfit } from '@/lib/inventory'
import type { useMarket } from './useMarket'
type Inputs = Pick<ReturnType<typeof useMarket>, 'purchasePrices' | 'avgRents' | 'avgRents7'> & {
  rentTotals: Map<number, HeldRent | null> | null
  showDetails: (i: CommodityItem) => void
}
export function inventoryColumns({ purchasePrices, avgRents, avgRents7, rentTotals, showDetails }: Inputs) {
  const compositeProfit = (item: CommodityItem, percent: boolean) =>
    inventoryProfit(item, purchasePrices.get(item.templateId), rentTotals?.get(item.templateId), percent)
  function profitColumn(percent: boolean): ProColumns<CommodityItem> {
    return {
      title: percent ? '综合租金盈亏%' : '综合租金盈亏(¥)',
      key: percent ? 'compositeProfitPct' : 'compositeProfitAbs',
      width: percent ? 150 : 160,
      align: 'right',
      sorter: (a, b) => (compositeProfit(a, percent)?.value ?? 0) - (compositeProfit(b, percent)?.value ?? 0),
      render: (_, item) => {
        if (!rentTotals || purchasePrices.get(item.templateId) === 'loading') return <Spin size="small" />
        const result = inventoryProfit(
          item,
          purchasePrices.get(item.templateId),
          rentTotals.get(item.templateId),
          percent,
        )
        if (!result) {
          const reason = !rentTotals.has(item.templateId)
            ? '租金或出售记录查询失败，请刷新重试'
            : !rentTotals.get(item.templateId)
              ? '无法确认在手饰品，请核对磨损值和出售记录'
              : '缺少求购价或购入价'
          return (
            <Tooltip title={reason}>
              <span>—</span>
            </Tooltip>
          )
        }
        const { value, net, average, rent } = result
        const color = value > 0 ? 'var(--mint)' : value < 0 ? 'var(--coral)' : '#a8b7c6'
        return (
          <Tooltip
            title={
              <>
                <div>
                  售价到手 ¥{net.toFixed(2)}，购入 ¥{result.cost.toFixed(2)}
                </div>
                <div>
                  在手租金 ¥{rent.total.toFixed(2)} ÷ {item.assetMergeCount || 1} = ¥{average.toFixed(2)}
                </div>
                {rent.excluded > 0 && <div>已排除售出饰品租金 ¥{rent.excluded.toFixed(2)}</div>}
              </>
            }
          >
            <button
              className="text-action"
              onClick={() => showDetails(item)}
              style={{ color, fontWeight: percent ? undefined : 500 }}
            >
              {value > 0 ? '+' : ''}
              {value.toFixed(2)}
              {percent ? '%' : ''}
            </button>
          </Tooltip>
        )
      },
    }
  }

  const columns: ProColumns<CommodityItem>[] = [
    {
      title: '饰品名称',
      dataIndex: 'commodityName',
      ellipsis: true,
      width: 300,
      fixed: 'left',
      render: (_, record) => {
        const purchasePrice = purchasePrices.get(record.templateId)
        const belowMarket =
          typeof purchasePrice === 'number' &&
          record.marketPrice != null &&
          record.marketPrice < purchasePrice
        const avgRent30 = avgRents.get(record.templateId)
        const avgRent7 = avgRents7.get(record.templateId)
        const rentAvg =
          typeof avgRent30 === 'number' && typeof avgRent7 === 'number'
            ? (avgRent30 + avgRent7) / 2
            : typeof avgRent30 === 'number'
              ? avgRent30
              : typeof avgRent7 === 'number'
                ? avgRent7
                : null
        const urgent = rentAvg !== null && rentAvg < 0.2
        const optimizable = rentAvg !== null && rentAvg >= 0.2 && rentAvg < 0.6
        return (
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: belowMarket ? 'var(--coral)' : 'rgba(255,255,255,0.85)', fontSize: 13 }}>
              {record.commodityName}
            </span>
            {urgent && (
              <Tag color="red" style={{ fontSize: 11, padding: '0 4px', lineHeight: '18px', flexShrink: 0 }}>
                亟需优化
              </Tag>
            )}
            {optimizable && (
              <Tag
                color="orange"
                style={{ fontSize: 11, padding: '0 4px', lineHeight: '18px', flexShrink: 0 }}
              >
                可优化
              </Tag>
            )}
          </span>
        )
      },
    },
    profitColumn(false),
    profitColumn(true),
    {
      title: '数量',
      dataIndex: 'assetMergeCount',
      width: 70,
      align: 'center',
      sorter: (a, b) => a.assetMergeCount - b.assetMergeCount,
    },
    {
      title: '购买均价',
      dataIndex: 'assetBuyPrice',
      width: 110,
      align: 'right',
      sorter: (a, b) => (a.assetBuyPrice ?? 0) - (b.assetBuyPrice ?? 0),
      render: (_, record) => (
        <span style={{ color: 'var(--mint)', fontWeight: 500 }}>
          {record.assetBuyPrice == null ? '—' : '¥' + record.assetBuyPrice.toFixed(2)}
        </span>
      ),
    },
    {
      title: '市场价',
      dataIndex: 'marketPrice',
      width: 110,
      align: 'right',
      sorter: (a, b) => (a.marketPrice ?? 0) - (b.marketPrice ?? 0),
      render: (_, record) => (
        <span style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 500 }}>
          {record.marketPrice == null ? '—' : '¥' + record.marketPrice.toFixed(2)}
        </span>
      ),
    },
    {
      title: '求购价',
      dataIndex: 'purchasePrice',
      width: 110,
      align: 'right',
      sorter: (a, b) => {
        const pa = purchasePrices.get(a.templateId)
        const pb = purchasePrices.get(b.templateId)
        return (typeof pa === 'number' ? pa : 0) - (typeof pb === 'number' ? pb : 0)
      },
      render: (_, record) => {
        const price = purchasePrices.get(record.templateId)
        if (price === 'loading') return <Spin size="small" />
        if (price == null) return <span style={{ color: '#94a6b8' }}>—</span>
        return <span style={{ color: 'var(--violet)', fontWeight: 500 }}>¥{price.toFixed(2)}</span>
      },
    },
    {
      title: '近30天均租',
      dataIndex: 'avgRent',
      width: 120,
      align: 'right',
      sorter: (a, b) => {
        const ra = avgRents.get(a.templateId)
        const rb = avgRents.get(b.templateId)
        return (typeof ra === 'number' ? ra : 0) - (typeof rb === 'number' ? rb : 0)
      },
      render: (_, record) => {
        const rent = avgRents.get(record.templateId)
        if (rent === 'loading') return <Spin size="small" />
        if (rent == null) return <span style={{ color: '#94a6b8' }}>—</span>
        return <span style={{ color: 'var(--sky)', fontWeight: 500 }}>¥{rent.toFixed(2)}</span>
      },
    },
    {
      title: '近7天均租',
      key: 'avgRent7',
      width: 120,
      align: 'right',
      sorter: (a, b) => {
        const ra = avgRents7.get(a.templateId)
        const rb = avgRents7.get(b.templateId)
        return (typeof ra === 'number' ? ra : 0) - (typeof rb === 'number' ? rb : 0)
      },
      render: (_, record) => {
        const rent = avgRents7.get(record.templateId)
        if (rent === 'loading') return <Spin size="small" />
        if (rent == null) return <span style={{ color: '#94a6b8' }}>—</span>
        return <span style={{ color: 'var(--sky)', fontWeight: 500 }}>¥{rent.toFixed(2)}</span>
      },
    },
    {
      title: '市价盈亏',
      dataIndex: 'profitAndLossPrice',
      width: 100,
      align: 'right',
      sorter: (a, b) => (a.profitAndLossPrice ?? 0) - (b.profitAndLossPrice ?? 0),
      render: (_, record) => {
        const val = record.profitAndLossPrice
        if (val == null) return '—'
        const color = val > 0 ? 'var(--mint)' : val < 0 ? 'var(--coral)' : '#a8b7c6'
        return (
          <span style={{ color, fontWeight: 500 }}>
            {val > 0 ? '+' : ''}
            {val.toFixed(2)}
          </span>
        )
      },
    },
    {
      title: '市价盈亏%',
      dataIndex: 'profitAndLossRange',
      width: 110,
      align: 'right',
      sorter: (a, b) => (a.profitAndLossRange ?? 0) - (b.profitAndLossRange ?? 0),
      render: (_, record) => {
        const val = record.profitAndLossRange
        if (val == null) return '—'
        const color = val > 0 ? 'var(--mint)' : val < 0 ? 'var(--coral)' : '#a8b7c6'
        return (
          <span style={{ color }}>
            {val > 0 ? '+' : ''}
            {val.toFixed(2)}%
          </span>
        )
      },
    },
    {
      title: '求购价差',
      key: 'absoluteProfit',
      width: 110,
      align: 'right',
      sorter: (a, b) => {
        const pa = purchasePrices.get(a.templateId)
        const pb = purchasePrices.get(b.templateId)
        const va = typeof pa === 'number' && a.assetBuyPrice ? pa - a.assetBuyPrice : 0
        const vb = typeof pb === 'number' && b.assetBuyPrice ? pb - b.assetBuyPrice : 0
        return va - vb
      },
      render: (_, record) => {
        const price = purchasePrices.get(record.templateId)
        if (price === 'loading') return <Spin size="small" />
        if (price == null) return <span style={{ color: '#94a6b8' }}>—</span>
        if (!record.assetBuyPrice) return '—'
        const val = price - record.assetBuyPrice
        const color = val > 0 ? 'var(--mint)' : val < 0 ? 'var(--coral)' : '#a8b7c6'
        return (
          <span style={{ color, fontWeight: 500 }}>
            {val > 0 ? '+' : ''}
            {val.toFixed(2)}
          </span>
        )
      },
    },
    {
      title: '求购价差%',
      key: 'absoluteProfitRange',
      width: 110,
      align: 'right',
      sorter: (a, b) => {
        const pa = purchasePrices.get(a.templateId)
        const pb = purchasePrices.get(b.templateId)
        const va =
          typeof pa === 'number' && a.assetBuyPrice ? ((pa - a.assetBuyPrice) / a.assetBuyPrice) * 100 : 0
        const vb =
          typeof pb === 'number' && b.assetBuyPrice ? ((pb - b.assetBuyPrice) / b.assetBuyPrice) * 100 : 0
        return va - vb
      },
      render: (_, record) => {
        const price = purchasePrices.get(record.templateId)
        if (price === 'loading') return <Spin size="small" />
        if (price == null) return <span style={{ color: '#94a6b8' }}>—</span>
        if (!record.assetBuyPrice) return <span style={{ color: '#94a6b8' }}>—</span>
        const val = ((price - record.assetBuyPrice) / record.assetBuyPrice) * 100
        const color = val > 0 ? 'var(--mint)' : val < 0 ? 'var(--coral)' : '#a8b7c6'
        return (
          <span style={{ color }}>
            {val > 0 ? '+' : ''}
            {val.toFixed(2)}%
          </span>
        )
      },
    },
  ]

  return columns
}
