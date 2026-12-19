import { allowed, denied } from '@/lib/access'
import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { getApiHeaders } from '@/lib/api-headers'

import { decompressResponse, platformFetch } from '@/lib/platform'

export async function GET(req: NextRequest) {
  if (!allowed(req.headers)) return denied()

  const keyword = req.nextUrl.searchParams.get('keyword')
  if (!keyword) {
    return NextResponse.json({ error: '缺少参数 keyword' }, { status: 400 })
  }

  try {
    const headers = getApiHeaders()
    const res = await platformFetch('https://api.youpin898.com/api/homepage/search/match', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        AppType: '3',
        Platform: 'ios',
        Version: '5.43.0',
        SessionId: headers['DeviceToken'],
        userId: process.env.YOUPIN_USER_ID ?? '',
        gameId: 730,
        listType: '10',
        keyWords: keyword,
      }),
    })

    const json = (await decompressResponse(res)) as {
      Code: number
      Msg?: string
      Data?: {
        dataList?: Array<{
          templateId: number
          commodityName: string
        }>
      }
    }

    if (json.Code !== 0) {
      return NextResponse.json({ ok: false, error: `code=${json.Code} ${json.Msg ?? ''}`, items: [] })
    }

    const items = (json.Data?.dataList ?? [])
      .filter((item) => item.templateId && item.commodityName)
      .map((item) => ({
        templateId: item.templateId,
        commodityName: item.commodityName,
      }))

    return NextResponse.json({ ok: true, items })
  } catch (e) {
    console.error('[commodity/search]', e)
    return NextResponse.json({ ok: false, error: String(e), items: [] }, { status: 500 })
  }
}
