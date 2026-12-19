import { gunzipSync } from 'node:zlib'
import { getApiHeaders } from './api-headers'

export async function decompressResponse(res: Response): Promise<unknown> {
  if (!res.ok)
    throw new PlatformError(
      '平台请求失败 HTTP ' + res.status,
      res.status === 429 || res.status === 408 || res.status >= 500,
    )
  const buf = Buffer.from(await res.arrayBuffer())
  const text = (buf[0] === 31 && buf[1] === 139 ? gunzipSync(buf) : buf).toString('utf8')
  // Preserve long IDs, without rewriting the contents of quoted strings.
  const safe = text.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (x) =>
    /^-?\d{16,}$/.test(x) ? '"' + x + '"' : x,
  )
  try {
    return JSON.parse(safe)
  } catch {
    throw new Error('平台返回格式异常')
  }
}
export async function platformFetch(url: string, options: RequestInit) {
  const timeout = AbortSignal.timeout(20000)
  return fetch(url, {
    ...options,
    cache: 'no-store',
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  })
}
export class PlatformError extends Error {
  constructor(
    message: string,
    public readonly retryable = false,
  ) {
    super(message)
  }
}
export async function platform<T>(
  path: string,
  body: Record<string, unknown>,
  method = 'POST',
  signal?: AbortSignal,
  compatibility?: 'empty-list' | 'init',
): Promise<T> {
  const headers = getApiHeaders()
  const response = await platformFetch('https://api.youpin898.com' + path, {
    method,
    headers,
    body: JSON.stringify({
      AppType: '3',
      Platform: 'ios',
      Version: headers.version,
      SessionId: headers.DeviceToken,
      ...body,
    }),
    signal,
  })
  const json = (await decompressResponse(response)) as { code?: number; Code?: number; data?: T; Data?: T }
  const code = json.code ?? json.Code
  // 旧版仅在改价链路使用这个兼容码。写入回执仍必须逐件确认。
  if (code === 9004001 && method === 'POST' && compatibility) {
    const value = json.data ?? json.Data
    if (
      compatibility === 'empty-list' &&
      (!value || (typeof value === 'object' && Object.keys(value).length === 0))
    )
      return { commodityInfoList: [] } as T
    return (value ?? {}) as T
  }
  if (code !== 0)
    throw new PlatformError(code === 84101 ? '有品登录已过期，请更新凭证' : '平台返回 code=' + code)
  return json.data ?? json.Data ?? (json as T)
}
