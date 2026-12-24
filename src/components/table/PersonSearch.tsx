"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { apiGet } from "@/api/client"
import type { OffsetPage } from "@/api/pagination"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"

type Hit = { ID: string; FirstName: string; LastName: string; Email: string }

/** One person of the platform by name or address: the value of a "person" filter. */
export function PersonSearch({ value, onPick, label }: { value: string; onPick: (id: string) => void; label: string }) {
  const t = useT()
  const [text, setText] = useState("")
  const [found, setFound] = useState<{ query: string; items: Hit[] } | null>(null)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const query = text.trim()

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      apiGet<OffsetPage<Hit>>(`/api/users?search=${encodeURIComponent(query)}&page=1&pageSize=20`)
        .then((page) => { if (active) { setFound({ query, items: page.Items ?? [] }); setFailed(null) } })
        .catch((cause) => { if (active) setFailed({ cause }) })
    }, query ? 250 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [query, reload])

  return <div className="flex flex-col gap-2">
    <Input type="search" autoFocus value={text} onChange={(event) => setText(event.target.value)} placeholder={t("admin.users.search")} aria-label={label} />
    <div className="flex h-56 flex-col overflow-y-auto">
      {failed ? <LoadError compact className="flex-1" message={t("admin.notif.broadcast.users.loadError")} error={failed.cause} onRetry={() => { setFailed(null); setReload((n) => n + 1) }} />
        : !found ? <LoadingArea compact className="flex-1" label={t("admin.loading")} />
        : found.items.length === 0 ? <EmptyState compact className="flex-1" message={t("admin.notif.broadcast.users.empty")} />
        : <ul role="radiogroup" aria-label={label}>{found.items.map((hit) => {
          const name = `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim()
          return <li key={hit.ID}><button type="button" role="radio" aria-checked={hit.ID === value} onClick={() => onPick(hit.ID)}
            className="flex w-full min-w-0 items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
            <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${hit.ID === value ? "bg-[var(--ib-action)]" : ""}`} />
            <span className="flex min-w-0 flex-col"><span className="truncate text-sm">{name || hit.Email}</span>{name && <span className="truncate text-xs text-muted-foreground">{hit.Email}</span>}</span>
          </button></li>
        })}</ul>}
    </div>
  </div>
}
