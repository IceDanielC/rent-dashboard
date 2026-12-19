import { Navigation } from '@/components/Dashboard'
import { sessionExpiry } from '@/lib/access'
import { dashboardPath, loginPath } from '@/lib/login-path'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import AntdProvider from './AntdProvider'

export const metadata: Metadata = {
  title: '转租收益记录',
  description: '悠悠有品转租收益可视化',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const request = headers()
  const path = request.get('x-dashboard-path') || '/'
  const url = new URL(path, 'http://localhost')
  const login = url.pathname === '/login'
  const expires = sessionExpiry(request)
  if (!login && !expires) redirect(loginPath(path))
  if (login && expires) redirect(dashboardPath(url.searchParams.get('next')))

  return (
    <html lang="zh-CN">
      <body>
        {expires ? (
          <AntdProvider>
            <Navigation sessionMs={expires - Date.now()} />
            {children}
          </AntdProvider>
        ) : (
          children
        )}
      </body>
    </html>
  )
}
