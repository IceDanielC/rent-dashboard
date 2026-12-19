for (const file of ['.env.production.local', '.env.local', '.env.production', '.env']) {
  if (require('node:fs').existsSync(file)) process.loadEnvFile(file)
}
async function health() {
  if (!process.env.DASHBOARD_PASSWORD) throw Error('DASHBOARD_PASSWORD is required')
  if (!/^\d+$/.test(process.argv[2] || '')) throw Error('Invalid check port')
  const api = 'http://127.0.0.1:' + process.argv[2] + '/api'
  for (let i = 0; i < 30; i++) {
    try {
      const login = await fetch(api + '/session', {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: process.env.DASHBOARD_PASSWORD }),
        signal: AbortSignal.timeout(2500),
      })
      const cookie = login.headers.get('set-cookie')?.split(';')[0]
      if (!login.ok || !cookie) throw Error('Login failed')
      const r = await fetch(api + '/stats', {
        redirect: 'error',
        headers: { cookie },
        signal: AbortSignal.timeout(2500),
      })
      const logout = await fetch(api + '/session', {
        method: 'DELETE',
        redirect: 'error',
        headers: { cookie },
        signal: AbortSignal.timeout(2500),
      })
      if (!r.ok || !logout.ok) throw Error('Stats or logout failed')
      const data = await r.json()
      if (data.buildId === process.argv[3] && (process.argv[4] !== 'empty' || data.total === 0)) return
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw Error('Health or build identity check failed')
}
health().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
