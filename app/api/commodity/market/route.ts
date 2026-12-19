import { allowed, denied } from '@/lib/access'
import { market } from '@/lib/market'
export const dynamic = 'force-dynamic'
export async function POST(req: Request) {
  if (!allowed(req.headers)) return denied()

  const { ids } = await req.json()
  if (!Array.isArray(ids) || ids.length > 12 || ids.some((id) => !Number.isSafeInteger(id) || id < 1))
    return Response.json({ error: '无效模板列表' }, { status: 400 })
  const quotes = await Promise.all(
    Array.from(new Set<number>(ids), async (id) => {
      const values = await Promise.allSettled([market(id, 'bid'), market(id, 'week'), market(id, 'month')])
      return { id, values: values.map((v) => (v.status === 'fulfilled' ? v.value : 'error')) }
    }),
  )
  return Response.json({ quotes })
}
