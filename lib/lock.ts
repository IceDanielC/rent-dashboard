import { randomUUID } from 'node:crypto'
import { getDb } from './db'

export async function withLock(key: string, run: () => Promise<Response>) {
  const db = getDb(),
    owner = randomUUID()
  const lock = db.prepare(
    'INSERT INTO job_locks VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE expires < ?',
  )
  if (!lock.run(key, owner, Date.now() + 120000, Date.now()).changes)
    return Response.json({ ok: false, error: '同一任务正在运行，请稍后再试' }, { status: 409 })
  const timer = setInterval(
    () =>
      db
        .prepare('UPDATE job_locks SET expires=? WHERE name=? AND owner=?')
        .run(Date.now() + 120000, key, owner),
    30000,
  )
  try {
    return await run()
  } finally {
    clearInterval(timer)
    db.prepare('DELETE FROM job_locks WHERE name=? AND owner=?').run(key, owner)
  }
}
