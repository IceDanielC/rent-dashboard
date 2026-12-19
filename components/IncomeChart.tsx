'use client'
import { useState } from 'react'
import { Button } from 'antd'
import {
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Line,
  ComposedChart,
  Brush,
} from 'recharts'
import type { TrendItem } from '@/lib/types'

interface Props {
  trend: TrendItem[]
}

const PRESETS = [
  { label: '近7天', days: 7 },
  { label: '近30天', days: 30 },
  { label: '近90天', days: 90 },
  { label: '全部', days: 0 },
]

export default function IncomeChart({ trend }: Props) {
  const [brushRange, setBrushRange] = useState<{ startIndex: number; endIndex: number } | null>(null)

  if (!trend.length) return null

  const data = trend.map((t) => ({
    date: t.date,
    租金收入: t.missing ? null : +t.income.toFixed(2),
    实际到手: t.missing ? null : +t.actual_income.toFixed(2),
    笔数: t.missing ? null : t.count,
  }))

  const total = data.length
  const startIndex = Math.min(brushRange?.startIndex ?? Math.max(0, total - 30), total - 1)
  const endIndex = Math.min(brushRange?.endIndex ?? total - 1, total - 1)

  function applyPreset(days: number) {
    if (days === 0) {
      setBrushRange({ startIndex: 0, endIndex: total - 1 })
    } else {
      setBrushRange({ startIndex: Math.max(0, total - days), endIndex: total - 1 })
    }
  }

  return (
    <div>
      <div className="bar" style={{ marginTop: 0 }}>
        <p className="hint" style={{ margin: 0 }}>
          {data[startIndex]?.date} 至 {data[endIndex]?.date} · 空白日期无同步记录，未推定为零收入
        </p>
        <div className="range-tabs">
          {PRESETS.map((p) => (
            <Button
              key={p.label}
              size="small"
              type={
                p.days === 0
                  ? startIndex === 0 && endIndex === total - 1
                    ? 'primary'
                    : 'text'
                  : startIndex === Math.max(0, total - p.days) && endIndex === total - 1 && p.days !== 0
                    ? 'primary'
                    : 'text'
              }
              onClick={() => applyPreset(p.days)}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={data} barCategoryGap="30%">
          <defs>
            <linearGradient id="income-bar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#69dfb9" stopOpacity={0.95} />
              <stop offset="1" stopColor="#69dfb9" stopOpacity={0.3} />
            </linearGradient>
            <linearGradient id="actual-bar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f6c86a" stopOpacity={0.95} />
              <stop offset="1" stopColor="#f6c86a" stopOpacity={0.3} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="rgba(148,172,196,0.1)" />
          <XAxis dataKey="date" tick={{ fill: '#7b8da0', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis
            yAxisId="left"
            tick={{ fill: '#7b8da0', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `¥${v}`}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            tick={{ fill: '#7b8da0', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148,172,196,0.06)' }}
            contentStyle={{
              background: '#1b2632',
              border: '1px solid rgba(148,172,196,0.22)',
              borderRadius: 10,
              boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
              color: '#e3eaf1',
              fontSize: 12,
            }}
            labelStyle={{ color: '#a8b7c6', marginBottom: 4 }}
            formatter={(v, name) => [name === '笔数' ? `${v} 笔` : `¥${v}`, name as string]}
          />
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{ fontSize: 12, paddingTop: 6 }}
            formatter={(value) => <span style={{ color: '#a8b7c6' }}>{value}</span>}
          />
          <Bar yAxisId="left" dataKey="租金收入" fill="url(#income-bar)" radius={[4, 4, 0, 0]} maxBarSize={16} />
          <Bar yAxisId="left" dataKey="实际到手" fill="url(#actual-bar)" radius={[4, 4, 0, 0]} maxBarSize={16} />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="笔数"
            stroke="#7ab6ff"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
          />
          <Brush
            dataKey="date"
            startIndex={startIndex}
            endIndex={endIndex}
            height={24}
            stroke="rgba(148,172,196,0.3)"
            fill="rgba(148,172,196,0.04)"
            travellerWidth={8}
            onChange={({ startIndex: s, endIndex: e }) => {
              if (s !== undefined && e !== undefined) {
                setBrushRange({ startIndex: s, endIndex: e })
              }
            }}
            tickFormatter={() => ''}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
