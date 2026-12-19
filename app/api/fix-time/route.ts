import { allowed, denied } from '@/lib/access'
import { getDb } from '@/lib/db'
import { detail, parseTime } from '@/lib/sync'
export const dynamic = 'force-dynamic'
// Diagnostics only. Equal timestamps alone are not evidence of an error.
export async function POST(req: Request) {
  if (!allowed(req.headers)) return denied()

  const { orderId } = await req.json()
  if (!orderId) return Response.json({ error: '请指定需要核对的订单号' }, { status: 400 })
  const row = getDb().prepare('SELECT msg_time FROM records WHERE order_no=?').get(String(orderId)) as
    { msg_time: string } | undefined
  if (!row) return Response.json({ error: '没有找到订单' }, { status: 404 })
  try {
    const expiry = parseTime((await detail(String(orderId))).leaseInfo?.expireTimeDesc)
    return Response.json({ ok: true, messageTime: row.msg_time, expiry, changed: false })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 })
  }
}
