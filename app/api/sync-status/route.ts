import { allowed, denied } from '@/lib/access'
import { getDb } from '@/lib/db'
export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  const read = getDb().prepare('SELECT value FROM meta WHERE key=?')
  const get = (k: string) => (read.get(k) as { value: string } | undefined)?.value ?? null
  const last = get('last_sync')
  return Response.json({
    resumable: !!get('sync_progress'),
    last_sync: last?.includes(' ') ? last.replace(' ', 'T') + '+08:00' : last,
    last_added: Number(get('last_sync_added')),
    last_attempt: get('last_attempt'),
    errors: JSON.parse(get('sync_errors') || '[]'),
    sales_at: get('sales_at'),
  })
}
