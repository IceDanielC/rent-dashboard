import { allowed, denied } from '@/lib/access'
import { market } from '@/lib/market'
export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
  if (!allowed(req.headers)) return denied()

  const query = new URL(req.url).searchParams
  const templateId = Number(query.get('templateId'))
  try {
    return Response.json({
      templateId,
      avgRent: await market(templateId, query.get('day') === '7' ? 'week' : 'month'),
    })
  } catch (e) {
    return Response.json({ templateId, avgRent: null, error: (e as Error).message }, { status: 502 })
  }
}
