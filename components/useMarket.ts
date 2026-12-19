import { useCallback, useRef, useState, useEffect } from 'react'
type Quote = number | null | 'loading'
type Row = { id: number; template: number }
export function useMarket() {
  const [purchasePrices, setBids] = useState(new Map<number, Quote>())
  const [avgRents, setMonth] = useState(new Map<number, Quote>())
  const [avgRents7, setWeek] = useState(new Map<number, Quote>())
  const [failures, fail] = useState<Row[]>([])
  const controller = useRef<AbortController>()
  useEffect(() => () => controller.current?.abort(), [])
  const loadMarket = useCallback(async (rows: Row[], retry = false) => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    const setters = [setBids, setWeek, setMonth]
    const ids = Array.from(new Set(rows.map((r) => r.template)))
    const failed: Row[] = []
    fail([])
    for (const set of setters)
      set((prev) => {
        const next = new Map<number, Quote>(retry ? prev : [])
        rows.forEach((row) => {
          if (!retry || typeof next.get(row.id) !== 'number') next.set(row.id, 'loading')
        })
        return next
      })
    for (let offset = 0; offset < ids.length; offset += 3) {
      if (current.signal.aborted) return
      if (offset > 0) {
        await new Promise((r) => setTimeout(r, 300))
        if (current.signal.aborted) return
      }
      const batch = ids.slice(offset, offset + 3)
      const values = new Map<number, (number | null | 'error')[]>()
      try {
        const res = await fetch('/api/commodity/market', {
          signal: current.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: batch }),
        })
        const data = await res.json().catch(() => null)
        if (!res.ok || !Array.isArray(data?.quotes)) throw new Error(`HTTP ${res.status}`)
        for (const quote of data.quotes) values.set(quote.id, quote.values)
      } catch {
        if (current.signal.aborted) return
      }
      if (current.signal.aborted) return
      const group = rows.filter((r) => batch.includes(r.template))
      failed.push(
        ...group.filter((r) => !values.has(r.template) || values.get(r.template)?.includes('error')),
      )
      setters.forEach((set, i) =>
        set((prev) => {
          const next = new Map(prev)
          for (const row of group) {
            const v = values.get(row.template)?.[i]
            if (typeof v === 'number') next.set(row.id, v)
            else if (v === null || typeof next.get(row.id) !== 'number') next.set(row.id, null)
          }
          return next
        }),
      )
    }
    fail(failed)
  }, [])
  const loading = [purchasePrices, avgRents7, avgRents].some((m) =>
    Array.from(m.values()).includes('loading'),
  )
  return {
    purchasePrices,
    avgRents,
    avgRents7,
    loadMarket,
    loading,
    failures,
    retry: () => loadMarket(failures, true),
  }
}
