'use client'
import { ConfigProvider, theme } from 'antd'
import zhCN from 'antd/locale/zh_CN'

export default function AntdProvider({ children }: { children: React.ReactNode }) {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorBgContainer: '#1c242d',
          colorBgElevated: '#26323e',
          colorBgLayout: '#10161d',
          colorBorder: '#3a4855',
          borderRadius: 8,
          colorPrimary: '#36bea0',
          colorTextSecondary: '#b5c4d2',
        },
      }}
    >
      {children}
    </ConfigProvider>
  )
}
