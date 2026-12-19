import { getDb } from './db'
import { platform, PlatformError } from './platform'
import { beijing, netRent } from './money'
type Message = { title: string; orderNo: string; createTime: string }
type Detail = {
  orderDetail: {
    orderNo: string
    orderStatusName: string
    leaseDays: number
    subletOriginOrderId?: string
    productDetail: { commodityName: string; exteriorName: string; abrade: string; assetId?: string }
  }
  leaseAmountInfo?: { firstLeaseAmount?: number; totalLeaseAmountDesc?: string }
  leaseInfo?: { expireTimeDesc?: string }
}
const target = new Set(['转租成功', '自动确认归还成功', '对方已续租'])
// Retry only read requests, with one deadline for the entire HTTP slice.
async function read<T>(path: string, body: Record<string, unknown>, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      return await platform<T>(path, body, 'POST', AbortSignal.any([signal, AbortSignal.timeout(6500)]))
    } catch (e) {
      const transient =
        e instanceof PlatformError
          ? e.retryable
          : e instanceof TypeError || (e as Error).name === 'TimeoutError'
      if (signal.aborted || !transient || attempt >= 2) throw e
      await new Promise((r) => setTimeout(r, 300 * 2 ** attempt))
    }
  }
}
export const detail = (orderId: string, signal = AbortSignal.timeout(23000)) =>
  read<Detail>('/api/youpin/bff/order/v2/detail', { orderId }, signal)
type Pending = { id: string; msg?: Message; key?: string }
type Progress = {
  page: number
  head: string
  oldest: string
  total: number
  seenPages: string[]
  pending: Pending[]
  finished: boolean
  added: number
  updated: number
  skipped: number
}

export function parseTime(value?: string) {
  if (!value) return ''
  const s = /^\d{13}$/.test(String(value))
    ? beijing(Number(value))
    : String(value).replaceAll('.', '-').replace('T', ' ')
  return /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? s : ''
}
const pause = () => new Promise((r) => setTimeout(r, 250))
export async function sync(start?: string, limit = 24) {
  const deadline = AbortSignal.timeout(25000)
  const since = Date.now()
  const db = getDb()
  const meta = db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)')
  const errors: string[] = []
  const visited = new Set<string>()
  let added = 0,
    updated = 0,
    skipped = 0,
    total = 0
  const existing = db.prepare('SELECT * FROM records WHERE order_no=?')
  const ignored = db.prepare('SELECT 1 FROM ignored_orders WHERE order_no=?')
  const manual = db.prepare('SELECT 1 FROM manual_edits WHERE order_no=?')
  const save =
    db.prepare(`INSERT INTO records(msg_time,msg_type,order_no,item_name,wear_level,wear_value,income,actual_income,lease_days,order_status,asset_id)
 VALUES(@time,@type,@id,@name,@level,@wear,@income,@net,@days,@status,@asset)
 ON CONFLICT(order_no) DO UPDATE SET income=excluded.income,actual_income=excluded.actual_income,lease_days=excluded.lease_days,
 order_status=excluded.order_status,asset_id=COALESCE(excluded.asset_id,records.asset_id)`)
  function record(data: Detail, msg?: Message) {
    const o = data.orderDetail,
      p = o?.productDetail,
      l = data.leaseAmountInfo
    if (!o?.orderNo || !p?.commodityName) throw new Error('订单信息不完整')
    const id = String(o.orderNo)
    visited.add(id)
    if (ignored.get(id) || manual.get(id)) {
      skipped++
      return id
    }
    const old = existing.get(id) as
      | {
          msg_time: string
          income: number
          actual_income: number
          order_status: string
          lease_days: number
          asset_id?: string
        }
      | undefined
    const time = old?.msg_time || parseTime(msg?.createTime) || parseTime(data.leaseInfo?.expireTimeDesc)
    if (!time) throw new Error('缺少历史时间，未入账')
    if (l?.firstLeaseAmount == null && !l?.totalLeaseAmountDesc) throw new Error('租金字段缺失')
    const income = l?.totalLeaseAmountDesc
      ? Number(l.totalLeaseAmountDesc.replace(/[￥¥,\s]/g, ''))
      : Number(l?.firstLeaseAmount) / 100
    if (!(income >= 0 && Number.isFinite(income))) throw new Error('缺少有效租金')
    if (
      old &&
      old.income === income &&
      old.order_status === o.orderStatusName &&
      old.lease_days === o.leaseDays &&
      (!p.assetId || old.asset_id === p.assetId)
    ) {
      skipped++
      return id
    }
    save.run({
      time,
      type: msg?.title ?? '订单补录',
      id,
      name: p.commodityName,
      level: p.exteriorName ?? '',
      wear: Number(p.abrade) || 0,
      income,
      net: old && old.income === income ? old.actual_income : netRent(income),
      days: o.leaseDays ?? old?.lease_days ?? 0,
      status: o.orderStatusName ?? old?.order_status ?? '',
      asset: p.assetId || null,
    })
    if (old) updated++
    else added++
    return id
  }
  const report = (id: string, e: unknown) => errors.push(id + ' · ' + (e as Error).message)
  if (start) {
    const key = 'sync_chain:' + start
    const resume = db.prepare('SELECT value FROM meta WHERE key=?').pluck().get(key) as string | undefined
    const saved = resume ? JSON.parse(resume) : null
    let id: string = saved?.id ?? start
    const chain = new Set<string>(saved?.completed ?? [])
    added = saved?.added ?? 0
    updated = saved?.updated ?? 0
    skipped = saved?.skipped ?? 0
    let attempts = 0
    while (id && id !== '0') {
      if (chain.has(id) || chain.size >= 100) {
        errors.push('链路循环或超过 100 笔，已停止')
        db.prepare('DELETE FROM meta WHERE key=?').run(key)
        break
      }
      if (attempts >= limit || Date.now() - since >= 18000) {
        meta.run(key, JSON.stringify({ id, completed: Array.from(chain), added, updated, skipped }))
        return Response.json(
          { ok: true, more: true, message: '已核对 ' + chain.size + ' 笔，正在继续补同步…' },
          { status: 202 },
        )
      }
      try {
        const d = await detail(id, deadline)
        record(d)
        attempts++
        chain.add(id)
        id = String(d.orderDetail.subletOriginOrderId ?? '')
        if (id && id !== '0') await pause()
      } catch (e) {
        meta.run(key, JSON.stringify({ id, completed: Array.from(chain), added, updated, skipped }))
        report(id, e)
        break
      }
    }
    if (!errors.length) db.prepare('DELETE FROM meta WHERE key=?').run(key)
    total = chain.size
  } else {
    meta.run('last_attempt', new Date().toISOString())
    const get = db.prepare('SELECT value FROM meta WHERE key=?').pluck()
    const cursor = get.get('mail_cursor')
    const previous = get.get('sync_progress') as string | undefined
    const job: Progress = previous
      ? JSON.parse(previous)
      : {
          page: 1,
          head: '',
          oldest: '',
          total: 0,
          seenPages: [],
          pending: [],
          finished: false,
          added: 0,
          updated: 0,
          skipped: 0,
        }
    const checkpoint = () => meta.run('sync_progress', JSON.stringify(job))
    const mapped = db.prepare('SELECT 1 FROM sync_map WHERE message_id=?')
    const remember = db.prepare('INSERT OR REPLACE INTO sync_map VALUES(?,?)')
    const more = () => Date.now() - since < 18000 && !deadline.aborted
    const failed: Pending[] = []
    let attempts = 0
    try {
      // Persist a page before processing it. Never move the success cursor until all
      // pages, failed orders and open-order checks have completed.
      while (more() && attempts < limit) {
        if (!job.pending.length) {
          if (job.finished) break
          const { datas, count } = await read<{ datas: Message[]; count?: number }>(
            '/api/youpin/mailbox/messageList',
            { pageIndex: job.page, pageSize: 500 },
            deadline,
          )
          if (!Array.isArray(datas) || (!datas.length && Number(count) > job.total))
            throw Error('消息分页不完整')
          const keyOf = (m: Message) => JSON.stringify([m.orderNo, m.createTime, m.title])
          const pageKey = datas.length ? keyOf(datas[0]) + '|' + keyOf(datas[datas.length - 1]) : ''
          if (pageKey && job.seenPages.includes(pageKey)) throw Error('消息分页重复')
          if (pageKey) job.seenPages.push(pageKey)
          if (!job.head && datas.length) job.head = keyOf(datas[0])
          let boundary = false
          job.total += datas.length
          for (const msg of datas) {
            const key = keyOf(msg)
            if (key === cursor) boundary = true
            const when = parseTime(msg.createTime)
            if (when && (!job.oldest || when < job.oldest)) job.oldest = when
            if (!target.has(msg.title)) continue
            const id = String(msg.orderNo || '')
            if (mapped.get(key) || ignored.get(id) || manual.get(id)) {
              job.skipped++
              continue
            }
            if (
              msg.title === '自动确认归还成功' &&
              ['完成', '已完成'].includes(
                (existing.get(id) as { order_status: string } | undefined)?.order_status ?? '',
              )
            ) {
              remember.run(key, id)
              job.skipped++
              continue
            }
            job.pending.push({ id, key, msg: { orderNo: id, title: msg.title, createTime: msg.createTime } })
          }
          job.page++
          job.finished = boundary || (count != null && count > 0 ? job.total >= count : datas.length < 500)
          if (job.finished) {
            const active = db
              .prepare(
                "SELECT order_no FROM records WHERE order_status IN ('租赁中','归还中','客服仲裁') AND order_no NOT IN (SELECT order_no FROM manual_edits)",
              )
              .pluck()
              .all() as string[]
            for (const id of active)
              if (!visited.has(id) && !job.pending.some((o) => o.id === id)) job.pending.push({ id })
          }
          if (!failed.length) checkpoint()
          continue
        }
        const work = job.pending[0]
        const { key, id, msg } = work
        if ((key && mapped.get(key)) || ignored.get(id) || manual.get(id)) {
          job.pending.shift()
          job.skipped++
          continue
        }
        attempts++
        try {
          if (!id) throw Error('消息缺订单号')
          const current = await detail(id, deadline)
          const origin =
            msg?.title === '转租成功' ? String(current.orderDetail?.subletOriginOrderId ?? '') : ''
          const data = origin && origin !== '0' ? await detail(origin, deadline) : current
          db.transaction(() => {
            const actual = record(data, msg)
            if (key) remember.run(key, actual)
          })()
          job.pending.shift()
        } catch (e) {
          report(id, e)
          failed.push(work)
          job.pending.shift()
          if ((e as Error).message.includes('登录已过期') || !id) break
        }
        await pause()
      }
    } catch (e) {
      report('同步', e)
    }
    job.pending.push(...failed)
    job.added += added
    job.updated += updated
    job.skipped += skipped
    added = job.added
    updated = job.updated
    skipped = job.skipped
    total = job.total
    const pending = !!job.pending.length || !job.finished
    db.transaction(() => {
      meta.run('sync_errors', JSON.stringify(errors))
      // A stale/broken order must not prevent newer messages from being discovered
      // forever. Once the scan is exhausted, retry against a fresh mailbox page.
      if (errors.length && job.finished && job.pending.length === failed.length) {
        db.prepare("DELETE FROM meta WHERE key='sync_progress'").run()
        return
      }
      if (errors.length || pending) {
        checkpoint()
        return
      }
      db.prepare("DELETE FROM meta WHERE key='sync_progress'").run()
      if (job.head) meta.run('mail_cursor', job.head)
      if (job.oldest)
        db.prepare(
          "INSERT INTO meta VALUES('covered_from',?) ON CONFLICT(key) DO UPDATE SET value=MIN(value,excluded.value)",
        ).run(job.oldest.slice(0, 10))
      meta.run('covered_until', beijing().slice(0, 10))
      meta.run('last_sync', new Date().toISOString())
      meta.run('last_sync_added', String(added))
    })()
    if (pending && !errors.length)
      return Response.json(
        {
          ok: true,
          more: true,
          added,
          updated,
          total_fetched: total,
          message: '已核对 ' + (added + updated + skipped) + ' 笔，继续分批同步…',
        },
        { status: 202 },
      )
  }
  const message =
    '新增 ' + added + ' 笔，更新 ' + updated + ' 笔，跳过 ' + skipped + ' 笔，失败 ' + errors.length + ' 笔'
  return Response.json(
    {
      ok: !errors.length,
      added,
      updated,
      skipped,
      total_fetched: total,
      message,
      errors,
      error: errors.length ? message + '。' + errors[0] : undefined,
    },
    { status: errors.length ? 502 : 200 },
  )
}
