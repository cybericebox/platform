"use client"

import { useCallback, useRef } from "react"
import { errorOr } from "@/i18n/apiError"
import { useT } from "@/i18n/useT"
import { toast } from "@/components/ui/toast"

/**
 * Instant controls in the rows of an index table: the change shows at once, saves go one after another, a refused one
 * takes back only its own fields and only when nobody changed them again. `settled` is awaited before the rows are
 * read again, so a read never brings back a value that is still being saved.
 */
export function useRowSaves<Row extends object>(keyOf: (row: Row) => string, save: (row: Row, patch: Partial<Row>) => Promise<unknown>) {
  const t = useT()
  const latest = useRef(new Map<string, Row>())
  const queue = useRef<Promise<void>>(Promise.resolve())
  const settled = useCallback(() => queue.current, [])
  const remember = useCallback((rows: readonly Row[], key: (row: Row) => string) => { latest.current = new Map(rows.map((row) => [key(row), row])) }, [])
  const change = (show: (id: string, patch: Partial<Row>) => void, row: Row, patch: Partial<Row>) => {
    const id = keyOf(row)
    const before = latest.current.get(id) ?? row
    const set = (part: Partial<Row>) => { latest.current.set(id, { ...(latest.current.get(id) ?? row), ...part }); show(id, part) }
    set(patch)
    queue.current = queue.current.then(async () => {
      try { await save(latest.current.get(id) ?? { ...row, ...patch }, patch) } catch (cause) {
        toast.error(errorOr(cause, t("admin.notif.settings.saveError")))
        const now = latest.current.get(id)
        const back = (Object.keys(patch) as (keyof Row)[]).filter((field) => now?.[field] === patch[field])
        if (back.length > 0) set(Object.fromEntries(back.map((field) => [field, before[field]])) as Partial<Row>)
      }
    })
  }
  return { settled, remember, change }
}
