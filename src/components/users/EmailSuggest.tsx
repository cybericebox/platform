"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { apiGet } from "@/api/client"
import type { OffsetPage } from "@/api/pagination"
import { Input } from "@/components/ui/input"
import { useRole } from "@/lib/useRole"

type Hit = { ID: string; FirstName: string; LastName: string; Email: string }

/** An address field that finds people of the platform by name or address; an address of nobody here can still be typed. */
export function EmailSuggest({ id, value, onChange, ...aria }: { id: string; value: string; onChange: (value: string) => void } & Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby">) {
  const t = useT()
  const { can } = useRole()
  const allowed = can("users.read")
  const [hits, setHits] = useState<{ query: string; items: Hit[] }>({ query: "", items: [] })
  const query = value.trim()

  useEffect(() => {
    if (!allowed || query.length < 2) return
    let active = true
    const timer = setTimeout(() => {
      apiGet<OffsetPage<Hit>>(`/api/users?search=${encodeURIComponent(query)}&page=1&pageSize=5`)
        .then((page) => { if (active) setHits({ query, items: page.Items ?? [] }) })
        .catch(() => { /* no suggestions: the address is typed by hand */ })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [allowed, query])

  const shown = query.length >= 2 && hits.query === query ? hits.items.filter((hit) => hit.Email.toLowerCase() !== query.toLowerCase()) : []
  return <div>
    <Input id={id} type="text" inputMode="email" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} placeholder={allowed ? t("admin.users.search") : undefined} {...aria} />
    {shown.length > 0 && <ul aria-label={t("admin.events.head.found")} className="mt-1 max-h-44 overflow-y-auto rounded-md border border-border bg-popover p-1">
      {shown.map((hit) => <li key={hit.ID}>
        <button type="button" onClick={() => onChange(hit.Email)} className="flex w-full min-w-0 flex-col rounded px-2 py-1.5 text-left hover:bg-accent">
          <span className="truncate text-sm text-foreground">{`${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim() || hit.Email}</span>
          <span className="truncate text-xs text-muted-foreground">{hit.Email}</span>
        </button>
      </li>)}
    </ul>}
  </div>
}
