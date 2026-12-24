"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState } from "react"
import { UserPlus } from "lucide-react"
import { apiGet } from "@/api/client"
import type { OffsetPage } from "@/api/pagination"
import { Input } from "@/components/ui/input"
import { LoadingArea } from "@/components/ui/spinner"
import { EMAIL_RE } from "@/lib/emailParse"
import { useRole } from "@/lib/useRole"

type Hit = { ID: string; FirstName: string; LastName: string; Email: string }
type Hits = { query: string; items: Hit[]; total: number; page: number }

const PAGE = 20
const nameOf = (hit: Hit) => `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim()
const read = (query: string, page: number) => apiGet<OffsetPage<Hit>>(`/api/users?search=${encodeURIComponent(query)}&page=${page}&pageSize=${PAGE}`)

/**
 * A person by name or address: the list under the field shows who fits and reads on while it is scrolled. A full address
 * nobody has gets one more row, the invitation of a new person. Who may not see users types the address by hand.
 */
export function EmailSuggest({ id, value, onChange, ...aria }: { id: string; value: string; onChange: (value: string) => void } & Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby">) {
  const t = useT()
  const { can } = useRole()
  const allowed = can("users.read")
  const [hits, setHits] = useState<Hits | null>(null)
  // What was chosen from the list: the list stays closed until the text changes.
  const [chosen, setChosen] = useState<{ value: string; isNew: boolean } | null>(null)
  const reading = useRef(false)
  const query = value.trim()
  const open = allowed && query.length >= 2 && chosen?.value !== query

  useEffect(() => {
    if (!open) return
    let active = true
    const timer = setTimeout(() => {
      read(query, 1)
        .then((page) => { if (active) setHits({ query, items: page.Items ?? [], total: page.Total ?? 0, page: 1 }) })
        .catch(() => { if (active) setHits({ query, items: [], total: 0, page: 1 }) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [open, query])

  function readOn(list: HTMLUListElement) {
    if (!hits || reading.current || hits.items.length >= hits.total || list.scrollTop + list.clientHeight < list.scrollHeight - 40) return
    reading.current = true
    read(hits.query, hits.page + 1)
      .then((page) => setHits((current) => current?.query === hits.query ? { ...current, page: hits.page + 1, total: page.Total ?? current.total, items: [...current.items, ...(page.Items ?? []).filter((item) => !current.items.some((known) => known.ID === item.ID))] } : current))
      .catch(() => { /* the rows read so far stay */ })
      .finally(() => { reading.current = false })
  }
  const choose = (address: string, isNew: boolean) => { setChosen({ value: address, isNew }); onChange(address) }

  const ready = hits?.query === query
  const known = ready && hits.items.some((hit) => hit.Email.toLowerCase() === query.toLowerCase())
  const invite = ready && !known && EMAIL_RE.test(query)
  const row = "flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
  return <div>
    <Input id={id} type="text" inputMode="email" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} placeholder={allowed ? t("admin.users.search") : undefined} {...aria} />
    {open && <div className="mt-1 rounded-md border border-border bg-popover">
      {!ready ? <LoadingArea compact className="h-24" /> : <>
        {hits.items.length > 0 && <ul aria-label={t("admin.events.head.found")} onScroll={(event) => readOn(event.currentTarget)} className="max-h-48 overflow-y-auto p-1">
          {hits.items.map((hit) => <li key={hit.ID}><button type="button" onClick={() => choose(hit.Email, false)} className={row}>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm text-foreground">{nameOf(hit) || hit.Email}</span>
              {nameOf(hit) && <span className="truncate text-xs text-muted-foreground">{hit.Email}</span>}
            </span>
          </button></li>)}
        </ul>}
        {invite && <div className={hits.items.length > 0 ? "border-t border-border p-1" : "p-1"}><button type="button" onClick={() => choose(query, true)} className={row}>
          <UserPlus aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate text-sm font-medium text-foreground">{t("admin.events.head.invite", { email: query })}</span>
        </button></div>}
        {!invite && hits.items.length === 0 && <p role="status" className="px-3 py-3 text-sm text-muted-foreground">{t("admin.events.head.nobody")}</p>}
      </>}
    </div>}
    {chosen?.isNew && chosen.value === query && <p role="status" className="mt-1.5 text-xs text-muted-foreground">{t("admin.events.head.willInvite")}</p>}
  </div>
}
