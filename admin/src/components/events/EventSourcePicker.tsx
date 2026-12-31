"use client"

import { SearchInput } from "@ui/table/search-input"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import * as Popover from "@radix-ui/react-popover"
import { ChevronDown } from "lucide-react"
import { listEventsIndex, type EventRow } from "@/api/events/catalog"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"

const PAGE_SIZE = 20
const DEBOUNCE_MS = 300

const search = (query: string) => listEventsIndex({ search: query, bag: {}, page: 1, pageSize: PAGE_SIZE, sortBy: "updated", sortDir: "desc", copySource: true })
const eventName = (event: EventRow) => event.Name || event.Tag

/**
 * The "copy from" choice of one event, searched on the server. Nothing is shown while the platform has no events
 * (copying is optional: the form works without it).
 */
export function EventSourcePicker({ value, onChange, help }: { value: EventRow | null; onChange: (event: EventRow | null) => void; help: React.ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [query, setQuery] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [hits, setHits] = useState<{ query: string; items: EventRow[] } | null>(null)
  const [failed, setFailed] = useState<{ query: string; cause: unknown } | null>(null)
  const [any, setAny] = useState(false)

  useEffect(() => {
    const next = text.trim()
    if (next === query) return
    const timer = setTimeout(() => setQuery(next), DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, query])

  useEffect(() => {
    let active = true
    search(query)
      .then((page) => {
        if (!active) return
        const items = page.Items ?? []
        setHits({ query, items })
        setFailed(null)
        if (items.length > 0) setAny(true)
      })
      .catch((cause) => { if (active) setFailed({ query, cause }) })
    return () => { active = false }
  }, [query, attempt])

  if (!any) return null

  function choose(event: EventRow | null) {
    onChange(event)
    setOpen(false)
    setText("")
    setQuery("")
  }

  const label = t("admin.events.create.copyFrom")
  const settled = hits?.query === query && text.trim() === query
  const option = (key: string, name: string, chosen: boolean, pick: () => void) => <li key={key}>
    <button type="button" role="radio" aria-checked={chosen} onClick={pick} className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-accent/10">
      <span aria-hidden="true" className="flex h-5 w-3 shrink-0 items-center justify-center">{chosen && <span className="h-2 w-2 rounded-full bg-current" />}</span>
      <span className="min-w-0 break-words">{name}</span>
    </button>
  </li>

  return <div className="space-y-1.5">
    <div className="flex items-center gap-1.5"><span className="text-sm font-medium">{label}</span>{help}</div>
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button type="button" variant="outline" aria-label={label} className="w-full justify-between font-normal">
          <span className="truncate">{value ? eventName(value) : t("admin.events.create.copyNone")}</span>
          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={8} className="z-50 w-[var(--radix-popover-trigger-width)] space-y-2 rounded-md border border-border bg-card p-2">
          <SearchInput className="w-full flex-none lg:max-w-none" clearLabel={t("ui.table.searchClear")} value={text} onChange={setText} label={t("admin.events.search")} />
          <div className="flex h-56 flex-col overflow-auto">
            {failed?.query === query ? <LoadError compact className="flex-1" message={t("admin.events.loadError")} error={failed.cause} onRetry={() => { setFailed(null); setHits(null); setAttempt((n) => n + 1) }} />
              : !settled ? <LoadingArea compact className="flex-1" label={t("admin.loading")} />
              : hits.items.length === 0 ? <EmptyState kind="event" search={!!query} compact className="flex-1" message={t("admin.events.empty")} />
              : <ul role="radiogroup" aria-label={label}>
                {!query && option("", t("admin.events.create.copyNone"), !value, () => choose(null))}
                {hits.items.map((item) => option(item.ID, eventName(item), value?.ID === item.ID, () => choose(item)))}
              </ul>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </div>
}
