import { allowed, denied } from '@/lib/access'
import { sync } from '@/lib/sync'
import { withLock } from '@/lib/lock'
export const dynamic = 'force-dynamic'
export async function POST(req: Request) {
  if (!allowed(req.headers)) return denied()

  const id = String((await req.json()).orderId ?? '').trim()
  if (!id || id === '0') return Response.json({ error: '请输入订单号' }, { status: 400 })
  return withLock('sync', () => sync(id))
}
