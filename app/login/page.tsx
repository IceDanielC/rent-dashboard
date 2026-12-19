import type { Metadata } from 'next'
import { dashboardPath } from '@/lib/login-path'
import LoginForm from './LoginForm'
import styles from './login.module.css'

export const metadata: Metadata = { title: '登录 · 转租账本' }

export default function LoginPage({ searchParams }: { searchParams: { next?: string | string[] } }) {
  const next = typeof searchParams.next === 'string' ? searchParams.next : null
  return (
    <main className={styles.page}>
      <TrendBackdrop />
      <section className={styles.card} aria-labelledby="ledger-title">
        <svg
          className={styles.logo}
          aria-hidden="true"
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 26 20 16 27 21 38 10m-9 0h9v9" />
          <path d="M12 33v4m8-11v11m8-7v7m8-13v13" />
        </svg>
        <h1 id="ledger-title">转租账本</h1>
        <p className={styles.subtitle}>管理员登录</p>
        <LoginForm destination={dashboardPath(next)} />
      </section>
    </main>
  )
}

function TrendBackdrop() {
  const trend =
    'M-10 520 C105 520 127 381 243 381 S340 453 437 453 S622 272 774 272 S912 365 1012 365 S1144 191 1264 191 S1390 260 1490 143'
  return (
    <svg className={styles.trend} aria-hidden="true" viewBox="0 0 1440 720" preserveAspectRatio="none">
      <defs>
        <linearGradient id="area" x2="0" y2="1">
          <stop stopColor="#f5b544" stopOpacity=".14" />
          <stop offset="1" stopColor="#f5b544" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="point">
          <stop stopColor="#ffd27a" stopOpacity=".44" />
          <stop offset="1" stopColor="#f5b544" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d={trend + ' V720 H-10Z'} fill="url(#area)" />
      <g fill="none" stroke="#f0b54e">
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            strokeOpacity={0.15 - i * 0.005}
            strokeWidth=".9"
            d={`M-10 ${539 + i * 8} C100 ${539 + i * 8} 128 ${400 + i * 12} 243 ${400 + i * 12}
              S340 ${472 + i * 3} 437 ${472 + i * 3} S622 420 774 420 S912 ${384 + i * 9} 1012 ${384 + i * 9}
              S1144 ${210 + i * 14} 1264 ${210 + i * 14} S1390 ${279 + i * 5} 1490 ${162 + i * 3}`}
          />
        ))}
        <path d={trend} strokeWidth="2" opacity=".75" />
      </g>
      {[
        [243, 381],
        [437, 453],
        [1012, 365],
        [1264, 191],
      ].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <path d="M0 0v200" stroke="#ffd98c" strokeOpacity=".35" strokeDasharray="3 6" />
          <circle r="28" fill="url(#point)" />
          <circle r="9" fill="#f0a92e" fillOpacity=".16" stroke="#f0a92e" strokeOpacity=".5" />
          <circle r="4" fill="#ffe2a3" />
        </g>
      ))}
    </svg>
  )
}
