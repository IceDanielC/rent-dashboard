'use client'

import { useState, type FormEvent } from 'react'
import {
  ArrowRightOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  LoadingOutlined,
  LockOutlined,
  UserOutlined,
} from '@ant-design/icons'
import styles from './login.module.css'

export default function LoginForm({ destination }: { destination: string }) {
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: String(data.get('username')).trim(),
          password: data.get('password'),
          remember: data.has('remember'),
        }),
      })
      const result = await response.json()
      if (response.ok && result.ok) {
        window.location.replace(destination)
        return
      }
      setError(result.error || '登录失败，请稍后重试')
    } catch {
      setError('无法连接到账本，请检查网络后重试')
    }
    setPending(false)
  }

  return (
    <form method="post" onSubmit={login} onChange={() => setError('')}>
      <label htmlFor="username">用户名</label>
      <div className={styles.field}>
        <UserOutlined aria-hidden="true" />
        <input
          id="username"
          name="username"
          autoComplete="username"
          defaultValue="admin"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="请输入用户名"
          required
        />
      </div>
      <label htmlFor="password">密码</label>
      <div className={styles.field}>
        <LockOutlined aria-hidden="true" />
        <input
          id="password"
          name="password"
          type={visible ? 'text' : 'password'}
          autoComplete="current-password"
          placeholder="请输入密码"
          required
        />
        <button
          type="button"
          className={styles.reveal}
          aria-label={visible ? '隐藏密码' : '显示密码'}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOutlined /> : <EyeInvisibleOutlined />}
        </button>
      </div>
      <label className={styles.remember}>
        <input type="checkbox" name="remember" />
        保持登录 7 天
      </label>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <button type="submit" className={styles.submit} disabled={pending}>
        {pending ? (
          <>
            登录中
            <LoadingOutlined aria-hidden="true" />
          </>
        ) : (
          <>
            登录
            <ArrowRightOutlined aria-hidden="true" />
          </>
        )}
      </button>
    </form>
  )
}
