'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  FundOutlined,
  AppstoreOutlined,
  SwapOutlined,
  StarOutlined,
  LogoutOutlined,
} from '@ant-design/icons'

const pages = [
  ['/', '租金', FundOutlined],
  ['/totalCommodity', '库存', AppstoreOutlined],
  ['/merchant-total', '交易', SwapOutlined],
  ['/watchlist', '关注', StarOutlined],
] as const
export function Navigation({ sessionMs }: { sessionMs: number }) {
  const current = usePathname()
  const channel = useRef<BroadcastChannel | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    // Recheck on the server. Another tab may have renewed the session.
    const timer = window.setTimeout(() => window.location.reload(), sessionMs)
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
    }
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('rent-session')
      channel.current.onmessage = () => window.location.reload()
    }
    window.addEventListener('pageshow', onShow)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', onShow)
      channel.current?.close()
    }
  }, [sessionMs])

  async function logout() {
    setLeaving(true)
    setFailed(false)
    try {
      const res = await fetch('/api/session', { method: 'DELETE' })
      if (!res.ok) throw new Error()
      channel.current?.postMessage('logout')
      window.location.replace('/login')
    } catch {
      setFailed(true)
      setLeaving(false)
    }
  }
  return (
    <header className="nav">
      <div>
        <strong>
          <FundOutlined /> 转租账本
        </strong>
        <nav aria-label="主导航">
          {pages.map(([url, label, Icon]) => (
            <Link key={url} href={url} aria-label={label} aria-current={current === url ? 'page' : undefined}>
              <Icon aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
        <button
          className="logout"
          type="button"
          disabled={leaving}
          onClick={logout}
          aria-label="退出登录"
          title="退出登录"
        >
          <LogoutOutlined />
          <span>{leaving ? '正在退出' : '退出登录'}</span>
        </button>
        {failed && (
          <span className="logout-error" role="alert">
            退出失败，请重试
          </span>
        )}
      </div>
    </header>
  )
}
export function Metrics({ rows }: { rows: [string, ReactNode, ReactNode?, ReactNode?][] }) {
  return (
    <div className="metrics">
      {rows.map(([label, value, note, icon]) => (
        <div key={label}>
          <span>
            {icon && (
              <i className="metric-icon" aria-hidden="true">
                {icon}
              </i>
            )}
            {label}
          </span>
          <strong>{value}</strong>
          {note && <small>{note}</small>}
        </div>
      ))}
    </div>
  )
}
export function useMobile() {
  const [mobile, set] = useState(false)
  useEffect(() => {
    const media = matchMedia('(max-width: 760px)')
    const update = () => set(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return mobile
}
export function Entry({
  label,
  value,
  note,
  children,
}: {
  label: ReactNode
  value: ReactNode
  note?: ReactNode
  children: ReactNode
}) {
  return (
    <details className="entry">
      <summary>
        <span>
          {label}
          <small>{note}</small>
        </span>
        <b>{value}</b>
      </summary>
      <div>{children}</div>
    </details>
  )
}
export function Money({ value }: { value: number | null }) {
  if (value === null || !Number.isFinite(value)) return <>待核对</>
  return (
    <span className={value > 0 ? 'up' : value < 0 ? 'down' : ''}>
      {value > 0 ? '+' : value < 0 ? '−' : ''}¥{Math.abs(value).toFixed(2)}
    </span>
  )
}
