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
        rows.forEach((row) => next.set(row.id, 'loading'))
        return next
      })
    for (let offset = 0; offset < ids.length; offset += 6) {
      if (current.signal.aborted) return
      const batch = ids.slice(offset, offset + 6)
      const values = new Map<number, (number | null | 'error')[]>()
      try {
        const res = await fetch('/api/commodity/market', {
          signal: current.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: batch }),
        })
        const data = await res.json()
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
            next.set(row.id, typeof v === 'number' ? v : null)
          }
          return next
        }),
      )
    }
    fail(failed)
  }, [])
  const loading = Array.from(purchasePrices.values()).includes('loading')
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
