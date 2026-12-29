"use client"

import { useEffect, useRef } from "react"
import { useCachedState } from "@host/lib/pageCache"

export type CursorStep = { next: string | null; total?: number | null }

/** «Back / Next» through a journal read by cursors. The address holds the page and where it starts (`at`), so «back» from
 *  an open record comes to the same page, and new rows do not move it. The starts already walked are kept; a page opened
 *  from its address alone is walked to from the first one. */
export function useCursorTrail({ viewKey, on, page, at, next, total, step, go }: {
  /** Names the filters, order and page size: another view has another trail. */
  viewKey: string
  on: boolean
  page: number
  at: string
  /** Where the page after the shown one starts; null when there is none. */
  next: string | null
  /** The total that came with the shown page; null when the server said none (it counts with the first page only). */
  total: number | null
  /** Reads the page that starts at `cursor` (null: the first). */
  step: (cursor: string | null, page: number) => Promise<CursorStep>
  go: (page: number, at: string) => void
}) {
  const [walked, setWalked] = useCachedState<{ starts: string[]; total: number | null }>(`table-cursors:${viewKey}`, { starts: [""], total: null }, true)
  const stepRef = useRef(step)
  useEffect(() => { stepRef.current = step })

  // Keeps the total of the first page; a later page opened from its address asks the first one for it.
  const asked = useRef("")
  useEffect(() => {
    if (!on) return
    if (total !== null) { setWalked((known) => known.total === total ? known : { ...known, total }); return }
    if (walked.total !== null || !at || asked.current === viewKey) return
    asked.current = viewKey
    stepRef.current(null, 1).then((head) => { if (head.total != null) setWalked((known) => ({ ...known, total: head.total! })) }).catch(() => { /* the page is read without it */ })
  }, [on, total, walked.total, at, viewKey, setWalked])

  async function walk(to: number) {
    const starts = [""]
    while (starts.length < to) {
      const answer = await stepRef.current(starts[starts.length - 1] || null, starts.length)
      if (!answer.next) break
      starts.push(answer.next)
    }
    setWalked((known) => ({ ...known, starts }))
    go(starts.length, starts[starts.length - 1])
  }

  function goToPage(to: number) {
    if (to <= 1) return go(1, "")
    if (to > page) {
      if (!next) return
      setWalked((known) => {
        const starts = known.starts.slice(0, page)
        starts[page - 1] = at
        starts[page] = next
        return { ...known, starts }
      })
      return go(to, next)
    }
    const start = walked.starts[to - 1]
    if (start !== undefined) return go(to, start)
    void walk(to).catch(() => go(1, ""))
  }

  return { total: total ?? walked.total, goToPage }
}
