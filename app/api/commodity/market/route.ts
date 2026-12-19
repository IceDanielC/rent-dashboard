import { allowed, denied } from '@/lib/access'
import { market } from '@/lib/market'
export const dynamic = 'force-dynamic'
const METRICS = ['bid', 'week', 'month'] as const
export async function POST(req: Request) {
  if (!allowed(req.headers)) return denied()

  const { ids } = await req.json().catch(() => ({}))
  if (!Array.isArray(ids) || ids.length > 12 || ids.some((id) => !Number.isSafeInteger(id) || id < 1))
    return Response.json({ error: '无效模板列表' }, { status: 400 })
  const quotes = await Promise.all(
    Array.from(new Set<number>(ids), async (id) => {
      const results = await Promise.allSettled(METRICS.map((metric) => market(id, metric)))
      return {
        id,
        values: results.map((v, index) => {
          if (v.status === 'fulfilled') return v.value
          console.error('[commodity/market]', id, METRICS[index], (v.reason as Error)?.message ?? v.reason)
          return 'error'
        }),
      }
    }),
  )
  return Response.json({ quotes })
}
