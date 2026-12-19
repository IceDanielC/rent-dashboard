export function readCents(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') throw Error('报价格式异常')
  const s = String(value ?? '')
    .trim()
    .replace(/^[¥￥]/, '')
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s)) throw new Error('报价格式异常')
  const cents = Math.round(Number(s.replaceAll(',', '')) * 100)
  if (!Number.isSafeInteger(cents) || cents < 1) throw new Error('价格必须大于零')
  return cents
}
export function quote(first: unknown, second: unknown, current: unknown) {
  const a = readCents(first),
    b = readCents(second),
    now = readCents(current)
  if (b < a || b > 2 * a) throw new Error('行情顺序或价差异常')
  const target = b - a >= 4 ? b - 2 : a - 1
  const floor = readCents(process.env.MIN_LEASE_PRICE ?? '0.01')
  const limit = Number(process.env.MAX_PRICE_CHANGE_PCT ?? 30)
  if (target < floor || !(limit > 0 && limit <= 100) || Math.abs(target - now) * 100 > now * limit)
    throw new Error('低于租金下限或变动超限')
  return (target / 100).toFixed(2)
}
export type PlatformRow = Record<string, unknown>
export function list(data: PlatformRow, keys: string[]) {
  for (const key of keys) if (Array.isArray(data[key])) return data[key] as PlatformRow[]
  throw new Error('平台明细缺失')
}
export const itemId = (v: PlatformRow) => String(v.CommodityId ?? v.commodityId ?? v.id ?? '')
// The bulk endpoint uses a full replacement. Never substitute made-up defaults.
const fields =
  'NomarlChargePercent VipChargePercent OriginCompensationType PrivateLeaseCommodity LeaseDeposit OpenLeaseActivity CompensationType Remark LeaseUnitPrice UseDepositSafeguard SupportZeroCD OpenUltraLongLease ZeroCDConfig VipSwitchStatus IsCanLease LeaseMaxDays IsCanSold LongLeaseDays'.split(
    ' ',
  )
export function currentSettings(row: PlatformRow) {
  const result: PlatformRow = { CommodityId: itemId(row) }
  for (const key of fields) {
    const alt = key[0].toLowerCase() + key.slice(1)
    const val =
      row[key] ??
      row[alt] ??
      (key === 'NomarlChargePercent' ? (row.NormalChargePercent ?? row.normalChargePercent) : undefined)
    if (val == null && ['Remark', 'NomarlChargePercent', 'VipChargePercent'].includes(key)) continue
    if (key === 'ZeroCDConfig' && val == null && [false, 0, '0'].includes(result.SupportZeroCD as number))
      continue
    if (val == null) throw new Error('缺少当前配置 ' + key + '，已阻止改价')
    result[key] = val
  }
  readCents(result.LeaseDeposit)
  readCents(result.LeaseUnitPrice)
  return result
}
export function receipt(rows: PlatformRow[], id: string) {
  const matches = rows.filter((r) => itemId(r) === id)
  if (matches.length !== 1) return 'unknown'
  const r = matches[0],
    ok = r.Success ?? r.success,
    code = r.Code ?? r.code
  if (
    ok === false ||
    (typeof code === 'number' && code !== 0) ||
    (typeof code === 'string' && /^-?\d+$/.test(code) && code !== '0')
  )
    return 'failed'
  return ok === true || code === 0 || code === '0' ? 'confirmed' : 'unknown'
}
