"use client"

import { SearchInput } from "./search-input"
import { useT } from "@host/i18n/useT"
import { useEffect, useState } from "react"
import { apiGet } from "@host/api/client"
import type { OffsetPage } from "@host/api/pagination"
import { CheckChoice } from "@ui/table/dot-choice"
import { EmptyState } from "@host/components/ui/empty-state"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import { useUserNames } from "@host/lib/userNames"

type Hit = { ID: string; FirstName: string; LastName: string; Email: string }

/** How many people are shown at once; the search finds the rest. */
const SHOWN = 10

/** People of the platform by name or address: the values of a "person" filter. The chosen ones stand first. */
export function PersonSearch({ values, onChange, label }: { values: string[]; onChange: (ids: string[]) => void; label: string }) {
  const t = useT()
  const [text, setText] = useState("")
  const [found, setFound] = useState<{ query: string; items: Hit[]; total: number } | null>(null)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const query = text.trim()
  // Who was chosen before the list opened; a click never moves a row.
  const [first] = useState(values)
  const names = useUserNames(first)

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      apiGet<OffsetPage<Hit>>(`/api/users?search=${encodeURIComponent(query)}&page=1&pageSize=${SHOWN}`)
        .then((page) => { if (active) { setFound({ query, items: page.Items ?? [], total: page.Total ?? 0 }); setFailed(null) } })
        .catch((cause) => { if (active) setFailed({ cause }) })
    }, query ? 250 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [query, reload])

  const row = (id: string, name: string, email?: string) => <li key={id}><CheckChoice checked={values.includes(id)} onPick={() => onChange(values.includes(id) ? values.filter((value) => value !== id) : [...values, id])}
    label={<><span className="block truncate">{name || email}</span>{name && email && <span className="block truncate text-xs text-(--ib-dim)">{email}</span>}</>} /></li>
  const pinned = found?.query === "" ? first : []
  const hits = (found?.items ?? []).filter((hit) => !pinned.includes(hit.ID))

  return <div className="flex flex-col gap-1">
    <SearchInput autoFocus className="w-full flex-none lg:max-w-none" value={text} onChange={setText} label={t("ui.table.people.search")} clearLabel={t("ui.table.searchClear")} />
    <div className="-mx-2 flex h-56 flex-col overflow-y-auto px-0.5 py-0.5">
      {failed ? <LoadError compact className="flex-1" message={t("ui.table.people.loadError")} error={failed.cause} onRetry={() => { setFailed(null); setReload((n) => n + 1) }} />
        : !found ? <LoadingArea compact className="flex-1" label={t("ui.loading")} />
        : pinned.length + hits.length === 0 ? <EmptyState kind="person" search={!!query} compact className="flex-1" message={t("ui.table.people.empty")} />
        : <ul role="group" aria-label={label}>
          {pinned.map((id) => row(id, names[id]?.name ?? id.slice(0, 8)))}
          {hits.map((hit) => row(hit.ID, `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim(), hit.Email))}
        </ul>}
    </div>
    {found && !failed && found.total > found.items.length && <p className="text-xs text-(--ib-dim)">{t("ui.table.valuesShown", { shown: found.items.length, total: found.total })}</p>}
  </div>
}
