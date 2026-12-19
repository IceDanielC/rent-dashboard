'use client'
import { Button, Checkbox, Modal, Popconfirm } from 'antd'
import { TagOutlined } from '@ant-design/icons'
import { useState } from 'react'
type Preview = {
  ok: boolean
  message?: string
  error?: string
  errors?: string[]
  batch?: string
  expires?: number
  items?: {
    name: string
    id: string
    current: string
    target: string
    state?: 'confirmed' | 'failed' | 'unknown'
  }[]
}
export default function Reprice() {
  const endpoint = '/api/commodity/one-click-set-lease-price'
  const [unresolved, setUnresolved] = useState<{ id: string; price: string; updated: number }[]>([])
  async function check() {
    const res = await fetch(endpoint)
    if (!res.ok) throw Error()
    const data = await res.json()
    setUnresolved(data.rows)
  }
  const [result, setResult] = useState<Preview>()
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  async function run(confirm = false) {
    if (busy) return
    setBusy(true)
    try {
      if (!confirm) await check()
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          confirm
            ? { action: 'confirm', ids: selected, batch: result?.batch, expires: result?.expires }
            : { action: 'preview' },
        ),
      })
      const next: Preview = await res.json()
      setSelected(next.batch ? (next.items?.map((i) => i.id) ?? []) : [])
      setResult(next)
      if (confirm) await check().catch(() => undefined)
    } catch {
      setResult({ ok: false, error: '未收到结果，请先核对平台记录' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button icon={<TagOutlined />} loading={busy} onClick={() => run()}>
        预览改价
      </Button>
      <Modal
        title="转租日租金"
        open={!!result}
        onCancel={() => !busy && setResult(undefined)}
        footer={
          <>
            <Button disabled={busy} onClick={() => setResult(undefined)}>
              关闭
            </Button>
            {result?.ok && result.batch && (
              <Button type="primary" disabled={!selected.length} loading={busy} onClick={() => run(true)}>
                确认修改 {selected.length} 件
              </Button>
            )}
          </>
        }
      >
        <p className={result?.ok ? 'hint' : 'warn'}>{result?.error || result?.message}</p>
        {!!unresolved.length && <p className="warn">以下商品需先在有品核对，仅暂停对应商品的改价。</p>}
        {unresolved.map((row) => (
          <div key={row.id} className="bar">
            商品 {row.id} · 目标 ¥{row.price}
            <Popconfirm
              title="已在平台核对该商品？解除后允许重新定价。"
              onConfirm={async () => {
                try {
                  const r = await fetch(endpoint, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...row, checked: true }),
                  })
                  if (!r.ok) throw Error()
                  await check()
                  setResult({ ok: false, message: '已解除该商品保护，重新预览后可修改' })
                } catch {
                  setResult({ ok: false, error: '状态已变化或连接失败，请关闭后重新核对' })
                }
              }}
            >
              <Button>已核对</Button>
            </Popconfirm>
          </div>
        ))}
        {result?.batch && <p>只提交勾选商品，保留押金和其他设置。5 分钟内有效，提交前会重新核价。</p>}
        {result?.items?.map((i) => (
          <div className="panel" key={i.id}>
            {result.batch ? (
              <Checkbox
                checked={selected.includes(i.id)}
                disabled={busy}
                onChange={(e) =>
                  setSelected((old) => (e.target.checked ? [...old, i.id] : old.filter((id) => id !== i.id)))
                }
              >
                {i.name}
              </Checkbox>
            ) : (
              i.name
            )}
            <small className="hint">{i.id}</small>¥{i.current} → ¥{i.target}　
            {i.state && { confirmed: '已确认', failed: '失败', unknown: '待核对' }[i.state]}
          </div>
        ))}
        {result?.errors?.map((e, i) => (
          <p key={i} className="warn">
            {e}
          </p>
        ))}
      </Modal>
    </>
  )
}
