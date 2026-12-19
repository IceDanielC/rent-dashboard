import { allowed, denied } from '@/lib/access'
import { sync } from '@/lib/sync'
import { withLock } from '@/lib/lock'
export const dynamic = 'force-dynamic'
export async function POST(req: Request) {
  if (!allowed(req.headers)) return denied()
  return withLock('sync', () => sync())
}
