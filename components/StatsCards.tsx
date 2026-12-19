'use client'
import {
  CaretDownOutlined,
  CaretUpOutlined,
  FilterOutlined,
  RiseOutlined,
  ThunderboltOutlined,
  WalletOutlined,
} from '@ant-design/icons'
import { Metrics } from './Dashboard'
import type { Stats } from '@/lib/types'
interface Props {
  stats: Stats | null
  loading: boolean
  filteredActual: number
  filteredCount: number
}

export default function StatsCards({ stats, loading, filteredActual, filteredCount }: Props) {
  const money = (v?: number) => (v == null ? '—' : '¥' + v.toFixed(2))
  const delta = (stats?.recent_30d_actual ?? 0) - (stats?.previous ?? 0)
  return (
    <>
      <Metrics
        rows={[
          [
            '近 30 日到手',
            money(stats?.recent_30d_actual),
            stats ? (
              <>
                <span className={'delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '')}>
                  {delta > 0 ? <CaretUpOutlined /> : delta < 0 ? <CaretDownOutlined /> : null}
                  {Math.abs(delta).toFixed(2)}
                </span>
                较前 30 日
              </>
            ) : (
              ''
            ),
            <RiseOutlined key="icon" />,
          ],
          ['今日到手', money(stats?.today_actual), '北京时间', <ThunderboltOutlined key="icon" />],
          [
            '累计到手',
            money(stats?.total_actual),
            '未确认状态 ' + money(stats?.unverified),
            <WalletOutlined key="icon" />,
          ],
          [
            '筛选到手',
            loading ? '…' : money(filteredActual),
            filteredCount + ' 笔记录',
            <FilterOutlined key="icon" />,
          ],
        ]}
      />
      {stats?.balance && (
        <div className="balance">
          按已同步记录归属
          <span className="chip">
            未匹配到出售 <b>{money(stats.balance.held)}</b>
          </span>
          <span className="chip">
            已售 <b>{money(stats.balance.sold)}</b>
          </span>
          <span className="chip">
            待核对 <b>{money(stats.balance.pending)}</b>
          </span>
          <span>· 到手金额含未确认订单</span>
        </div>
      )}
    </>
  )
}
