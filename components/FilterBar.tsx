'use client'
import { Form, Input, Button, DatePicker, Checkbox, InputNumber, Space } from 'antd'
import { SearchOutlined, ReloadOutlined } from '@ant-design/icons'
import { useState } from 'react'
import type dayjs from 'dayjs'

export interface Filters {
  dateFrom: string
  dateTo: string
  keyword: string
  orderNo: string
  wearLevels: string[]
  wearValueMin: string
  wearValueMax: string
  orderStatus: string
}

interface Props {
  filters: Filters
  onChange: (f: Filters) => void
  onReset: () => void
}

const WEAR_LEVELS = ['久经沙场', '略有磨损', '战痕累累', '崭新出厂', '轻微磨损', '破损不堪', '无涂装']

export default function FilterBar({ filters, onChange, onReset }: Props) {
  const [advanced, setAdvanced] = useState(false)
  const [form] = Form.useForm()

  function handleValuesChange(_: unknown, all: Record<string, unknown>) {
    const dateRange = all.dateRange as [dayjs.Dayjs | null, dayjs.Dayjs | null] | null
    onChange({
      dateFrom: dateRange?.[0]?.format('YYYY-MM-DD') ?? '',
      dateTo: dateRange?.[1]?.format('YYYY-MM-DD') ?? '',
      keyword: (all.keyword as string) ?? '',
      orderNo: (all.orderNo as string) ?? '',
      wearLevels: (all.wearLevels as string[]) ?? [],
      wearValueMin: all.wearValueMin != null ? String(all.wearValueMin) : '',
      wearValueMax: all.wearValueMax != null ? String(all.wearValueMax) : '',
      orderStatus: (all.orderStatus as string) ?? '',
    })
  }

  function handleReset() {
    form.resetFields()
    onReset()
  }

  return (
    <div className={'panel filter ' + (advanced ? 'expanded' : '')}>
      <Form
        form={form}
        layout="inline"
        onValuesChange={handleValuesChange}
        style={{ gap: 8, rowGap: 12, flexWrap: 'wrap' }}
      >
        <Form.Item name="keyword" label="饰品名称" style={{ marginBottom: 8 }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#9fb3c6' }} />}
            placeholder="输入关键词"
            allowClear
            style={{ width: 'min(230px, calc(100vw - 145px))' }}
          />
        </Form.Item>

        <Form.Item name="dateRange" label="时间范围" style={{ marginBottom: 8 }}>
          <DatePicker.RangePicker
            format="YYYY-MM-DD"
            placeholder={['开始日期', '结束日期']}
            allowClear
            style={{ width: 'min(240px, calc(100vw - 145px))' }}
          />
        </Form.Item>

        <Button aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
          {advanced ? '收起筛选' : '更多筛选'}
          {filters.orderNo ||
          filters.orderStatus ||
          filters.wearLevels.length ||
          filters.wearValueMin ||
          filters.wearValueMax
            ? ' · 已启用'
            : ''}
        </Button>
        <Button icon={<ReloadOutlined />} onClick={handleReset}>
          重置
        </Button>
        <div className="advanced">
          <Form.Item name="orderNo" label="订单号" style={{ marginBottom: 8 }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#9fb3c6' }} />}
              placeholder="输入订单号"
              allowClear
              style={{ width: 'min(230px, calc(100vw - 145px))' }}
            />
          </Form.Item>

          <Form.Item name="orderStatus" label="状态">
            <Input allowClear placeholder="租赁中 / 未确认" style={{ width: 150 }} />
          </Form.Item>
          <Form.Item name="wearLevels" label="磨损等级" style={{ marginBottom: 8, flexBasis: '100%' }}>
            <Checkbox.Group options={WEAR_LEVELS} style={{ flexWrap: 'wrap', gap: 4 }} />
          </Form.Item>

          <Form.Item label="磨损值（六位）" style={{ marginBottom: 8 }}>
            <Space.Compact>
              <Form.Item name="wearValueMin" noStyle>
                <InputNumber
                  placeholder="最小值"
                  min={0}
                  max={1}
                  step={0.01}
                  precision={6}
                  style={{ width: 'min(120px, calc(50vw - 106px))' }}
                />
              </Form.Item>
              <span style={{ padding: '0 8px', lineHeight: '32px', color: '#9fb3c6' }}>~</span>
              <Form.Item name="wearValueMax" noStyle>
                <InputNumber
                  placeholder="最大值"
                  min={0}
                  max={1}
                  step={0.01}
                  precision={6}
                  style={{ width: 'min(120px, calc(50vw - 106px))' }}
                />
              </Form.Item>
            </Space.Compact>
          </Form.Item>
        </div>
      </Form>
    </div>
  )
}
