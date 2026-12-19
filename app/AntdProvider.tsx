'use client'
import { ConfigProvider, theme } from 'antd'
import zhCN from 'antd/locale/zh_CN'

// 与 globals.css 中的 :root 变量保持一致
const ink = '#e3eaf1'
const soft = '#a8b7c6'
const panel = '#141c25'
const raised = '#18222d'
// 琥珀金主题：填充色上的文字统一用深色，白字在琥珀底上看不清
const accent = '#f6c86a'
const onAccent = '#2b1d05'

export default function AntdProvider({ children }: { children: React.ReactNode }) {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#f0a92e',
          colorLink: '#7ab6ff',
          colorSuccess: '#45cf9c',
          colorWarning: '#f59a4d',
          colorError: '#f2686b',
          colorBgLayout: '#0c1218',
          colorBgContainer: panel,
          colorBgElevated: '#1b2632',
          colorBorder: '#2d3c4a',
          colorBorderSecondary: '#222e3a',
          colorText: ink,
          colorTextSecondary: soft,
          colorTextTertiary: '#7b8da0',
          borderRadius: 8,
          borderRadiusLG: 14,
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
        },
        components: {
          Button: {
            fontWeight: 500,
            primaryColor: onAccent,
            primaryShadow: '0 4px 14px rgba(240, 169, 46, 0.22)',
            dangerColor: '#2a0b0b',
            defaultBg: 'rgba(148, 172, 196, 0.06)',
            defaultBorderColor: 'rgba(148, 172, 196, 0.22)',
            defaultColor: ink,
            defaultHoverBg: 'rgba(246, 200, 106, 0.08)',
            defaultHoverBorderColor: 'rgba(246, 200, 106, 0.5)',
            defaultHoverColor: accent,
            defaultShadow: 'none',
          },
          Checkbox: {
            colorWhite: onAccent,
          },
          DatePicker: {
            colorTextLightSolid: onAccent,
          },
          Table: {
            headerBg: raised,
            headerColor: soft,
            headerSplitColor: 'transparent',
            headerSortActiveBg: '#1c2733',
            headerSortHoverBg: '#1c2733',
            bodySortBg: '#161f29',
            rowHoverBg: '#19242f',
            borderColor: '#202b37',
            headerBorderRadius: 14,
            footerBg: raised,
          },
          Modal: {
            contentBg: '#17212b',
            headerBg: '#17212b',
            titleFontSize: 16,
          },
          Tabs: {
            itemColor: soft,
            itemHoverColor: ink,
            titleFontSize: 15,
          },
          Tag: {
            defaultBg: 'rgba(148, 172, 196, 0.1)',
            defaultColor: '#c3d0dc',
          },
        },
      }}
    >
      {children}
    </ConfigProvider>
  )
}
