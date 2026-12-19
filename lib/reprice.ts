import { randomUUID, createHash } from 'node:crypto'
import { getDb } from './db'
import { platform } from './platform'
import { currentSettings, itemId, list, quote, receipt, readCents, type PlatformRow } from './pricing'

const base = '/api/youpin/bff/new/commodity/'
const version = { Version: '5.45.0' }
const listKeys = ['commodityInfoList', 'CommodityInfoList']
const configKeys = [...listKeys, 'Commoditys', 'commoditys', 'commodityList', 'CommodityList']
type Item = { id: string; name: string; current: string; target: string }
type Offer = { item: Item; payload: PlatformRow; fingerprint: string }
type Preview = { expires: number; fingerprints: Record<string, string> }
type Selection = { action?: string; ids?: string[]; batch?: string; expires?: number }

async function candidates(path: string) {
  const data = await platform<PlatformRow>(base + path, version, 'POST', undefined, 'empty-list')
  if (listKeys.some((k) => data[k] === null) && listKeys.every((k) => data[k] == null)) return []
  return list(data, listKeys)
}
async function configs(ids: string[]) {
  const data = await platform<PlatformRow>(
    base + 'commodity/change/price/v3/init/info',
    { ...version, commodityIdList: ids, changePriceChannel: 0 },
    'POST',
    undefined,
    'init',
  )
  return list(data, configKeys)
}
async function prepare(id: string, row: PlatformRow, settings: PlatformRow[]): Promise<Offer | null> {
  const matches = settings.filter((v) => v && itemId(v) === id)
  if (matches.length !== 1) throw Error('找不到唯一当前配置')
  const config = currentSettings(matches[0])
  await new Promise((r) => setTimeout(r, 500))
  const data = await platform<PlatformRow>('/api/homepage/v3/detail/commodity/list/lease', {
    ...version,
    stickerAbrade: 0,
    haveBuZhangType: 0,
    sortTypeKey: 'LEASE_DEFAULT',
    gameId: 730,
    templateId: Number(row.templateId),
    sortType: 1,
    listType: 30,
  })
  const [a, b] = list(data, ['CommodityList', 'commodityList'])
  if (!a || !b) throw Error('有效租价不足两档')
  const target = quote(
    a.LeaseUnitPrice ?? a.leaseUnitPrice,
    b.LeaseUnitPrice ?? b.leaseUnitPrice,
    config.LeaseUnitPrice,
  )
  if (readCents(target) === readCents(config.LeaseUnitPrice)) return null
  const item = {
    id,
    name: String(row.commodityName ?? row.commodityHashName),
    current: String(config.LeaseUnitPrice),
    target,
  }
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([config, row.templateId, row.commodityHashName, target]))
    .digest('hex')
  return { item, payload: { ...config, LeaseUnitPrice: target }, fingerprint }
}
async function plan(selected?: Map<string, string>) {
  const db = getDb()
  const source = await Promise.all(
    ['v1/commodity/zero/cd/soon/due/list', 'v1/commodity/list/zeroCDLease'].map(candidates),
  )
  const byId = new Map<string, PlatformRow>(),
    blocked = new Set<string>()
  const errors: string[] = [],
    offers: Offer[] = []
  const prior = db.prepare('SELECT state,price,updated FROM pricing_log WHERE id=?')
  for (const row of source.flat()) {
    if (!row || typeof row !== 'object') {
      errors.push('商品标识缺失')
      continue
    }
    const id = itemId(row)
    if ((selected && !selected.has(id)) || blocked.has(id)) continue
    const previous = byId.get(id)
    let reason = ''
    if (!id || !row.commodityHashName || !(Number(row.templateId) > 0)) reason = '商品标识或模板缺失'
    else if (
      previous &&
      (String(previous.templateId) !== String(row.templateId) ||
        previous.commodityHashName !== row.commodityHashName)
    )
      reason = '商品模板冲突'
    const last = prior.get(id) as { state: string } | undefined
    if (last && ['pending', 'unknown'].includes(last.state)) reason = '上次回执待核对'
    if (reason) {
      blocked.add(id)
      byId.delete(id)
      errors.push((id || '未知商品') + ' · ' + reason)
    } else byId.set(id, row)
  }
  if (selected)
    for (const id of Array.from(selected.keys()))
      if (!byId.has(id) && !blocked.has(id)) errors.push(id + ' · 已不在待改列表')
  if (!byId.size) return { offers, errors }
  await platform(
    '/api/youpin/commodity/inventory/v1/upload/init',
    {
      ...version,
      GameID: '730',
      uploadChannel: 0,
      hashNameList: Array.from(byId.values(), (r) => r.commodityHashName),
    },
    'POST',
    undefined,
    'init',
  )
  const settings = await configs(Array.from(byId.keys()))
  for (const [id, row] of Array.from(byId)) {
    try {
      const offer = await prepare(id, row, settings)
      if (!offer) continue
      if (selected && selected.get(id) !== offer.fingerprint) throw Error('报价或原配置已变化，请重新预览')
      const last = prior.get(id) as { state: string; price: string; updated: number } | undefined
      if (
        last?.state === 'confirmed' &&
        last.price === offer.item.target &&
        Date.now() - last.updated < 1200000
      )
        throw Error('本轮已确认该价格')
      offers.push(offer)
    } catch (e) {
      errors.push(String(row.commodityName ?? row.commodityHashName) + ' · ' + (e as Error).message)
    }
  }
  return { offers, errors }
}
async function submitOffers(offers: Offer[], errors: string[], batch: string) {
  const db = getDb()
  const write = db.prepare('INSERT OR REPLACE INTO pricing_log VALUES(?,?,?,?,?)')
  db.transaction(() =>
    offers.forEach(({ item }) => write.run(item.id, batch, 'pending', item.target, Date.now())),
  )()
  let rows: PlatformRow[] = []
  try {
    const result = await platform<PlatformRow>(
      '/api/commodity/Commodity/PriceChangeWithLeaseV2',
      { ...version, GameID: '730', Commoditys: offers.map((o) => o.payload) },
      'PUT',
    )
    rows = list(result, configKeys).filter((r) => r && typeof r === 'object')
  } catch {
    /* An ambiguous write can only be verified by reading, never replaying. */
  }
  const items = offers.map(({ item }) => ({ ...item, state: receipt(rows, item.id) }))
  const unknown = items.filter((r) => r.state === 'unknown')
  if (unknown.length) {
    try {
      const after = await configs(unknown.map((i) => i.id))
      for (const item of unknown) {
        const found = after.filter((r) => r && itemId(r) === item.id)
        if (found.length !== 1) continue
        try {
          if (readCents(found[0].LeaseUnitPrice ?? found[0].leaseUnitPrice) === readCents(item.target))
            item.state = 'confirmed'
        } catch {
          /* Missing price, retain this item's guard. */
        }
      }
    } catch {
      /* Leave unmatched items for manual verification. */
    }
  }
  db.transaction(() => {
    items.forEach((r) => write.run(r.id, batch, r.state, r.target, Date.now()))
    db.prepare('INSERT INTO price_history VALUES(?,?)').run(batch + '-' + Date.now(), JSON.stringify(items))
  })()
  const confirmed = items.filter((r) => r.state === 'confirmed').length
  const ok = confirmed === items.length
  const message = '已确认 ' + confirmed + ' / ' + items.length + ' 件，跳过 ' + errors.length + ' 件'
  return Response.json(
    { ok, items, errors, message, error: ok ? undefined : message + '。请核对失败或未知项。' },
    { status: ok ? 200 : 502 },
  )
}
export async function reprice(body: Selection, task: boolean) {
  const db = getDb()
  const submit = task ? process.env.AUTO_REPRICE === 'true' : body.action === 'confirm'
  const invalid = () =>
    Response.json({ ok: false, error: '预览已过期、已使用或勾选无效，请重新预览' }, { status: 409 })
  let selected: Map<string, string> | undefined
  const batch = submit && !task ? body.batch : randomUUID()
  if (!batch || typeof batch !== 'string') return invalid()
  const key = 'price_preview:' + batch
  if (submit && !task) {
    const raw = db.prepare('SELECT value FROM meta WHERE key=?').pluck().get(key) as string | undefined
    if (!raw) return invalid()
    const saved = JSON.parse(raw) as Preview
    const ids = body.ids === undefined ? Object.keys(saved.fingerprints) : body.ids
    if (
      saved.expires !== body.expires ||
      saved.expires <= Date.now() ||
      !Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => typeof id !== 'string' || !Object.hasOwn(saved.fingerprints, id))
    )
      return invalid()
    selected = new Map(ids.map((id) => [id, saved.fingerprints[id]]))
  }
  const { offers, errors } = await plan(selected)
  if (!offers.length) {
    if (errors.length)
      return Response.json(
        { ok: false, errors, error: '没有可安全提交的商品，未执行改价' },
        { status: selected ? 409 : 422 },
      )
    return Response.json({ ok: true, items: [], message: '没有需要调整的商品' })
  }
  if (!submit) {
    const expires = Date.now() + 300000
    if (!task) {
      const fingerprints = Object.fromEntries(offers.map((o) => [o.item.id, o.fingerprint]))
      db.prepare(
        "DELETE FROM meta WHERE key GLOB 'price_preview:*' AND json_extract(value,'$.expires')<=?",
      ).run(Date.now())
      db.prepare('INSERT INTO meta VALUES(?,?)').run(key, JSON.stringify({ expires, fingerprints }))
    }
    return Response.json({
      ok: true,
      items: offers.map((o) => o.item),
      batch,
      errors,
      expires,
      message: '仅预览，尚未改价。跳过 ' + errors.length + ' 件',
    })
  }
  if (
    selected &&
    (!body.expires ||
      Date.now() > body.expires ||
      !db.prepare('DELETE FROM meta WHERE key=?').run(key).changes)
  )
    return invalid()
  return submitOffers(offers, errors, batch)
}
