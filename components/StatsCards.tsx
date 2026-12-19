'use client'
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
            stats ? '较前 30 日 ' + (delta > 0 ? '+' : '') + delta.toFixed(2) : '',
          ],
          ['今日到手', money(stats?.today_actual), '北京时间'],
          ['累计到手', money(stats?.total_actual), '未确认状态 ' + money(stats?.unverified)],
          ['筛选到手', loading ? '…' : money(filteredActual), filteredCount + ' 笔记录'],
        ]}
      />
      {stats?.balance && (
        <p className="hint">
          按已同步记录归属　未匹配到出售 {money(stats.balance.held)}　已售 {money(stats.balance.sold)}　待核对{' '}
          {money(stats.balance.pending)}　·　到手金额含未确认订单
        </p>
      )}
    </>
  )
}
