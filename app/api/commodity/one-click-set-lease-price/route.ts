import { allowed, denied } from '@/lib/access'
import { getDb } from '@/lib/db'
import { withLock } from '@/lib/lock'
import { reprice } from '@/lib/reprice'
export const dynamic = 'force-dynamic'
export async function POST(req: Request) {
  if (!allowed(req.headers, true)) return denied()
  const task = req.headers.get('authorization')?.startsWith('Bearer ') === true
  const body = await req.json().catch(() => ({}))
  return withLock('pricing', async () => {
    try {
      return await reprice(body ?? {}, task)
    } catch (e) {
      return Response.json({ ok: false, error: (e as Error).message }, { status: 502 })
    }
  })
}

// Only the administrator can clear an unknown result after checking the platform.
// A late response must never clear the guard for a newer submission.
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()
  const rows = getDb()
    .prepare(
      "SELECT id, price, updated FROM pricing_log WHERE state IN ('pending','unknown') ORDER BY updated DESC",
    )
    .all()
  return Response.json({ rows })
}
export async function PATCH(req: Request) {
  if (!allowed(req.headers)) return denied()
  const { id, updated, checked } = await req.json()
  if (checked !== true || typeof id !== 'string' || !Number.isSafeInteger(updated))
    return Response.json({ ok: false }, { status: 400 })
  return withLock('pricing', async () => {
    const changed = getDb()
      .prepare(
        "UPDATE pricing_log SET state='reviewed' WHERE id=? AND updated=? AND state IN ('pending','unknown')",
      )
      .run(id, updated)
    return Response.json({ ok: changed.changes === 1 }, { status: changed.changes ? 200 : 409 })
  })
}
