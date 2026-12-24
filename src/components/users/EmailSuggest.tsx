"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState } from "react"
import { UserPlus, X } from "lucide-react"
import { apiGet } from "@/api/client"
import type { OffsetPage } from "@/api/pagination"
import { Avatar } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"
import { EMAIL_RE } from "@/lib/emailParse"
import { useRole } from "@/lib/useRole"

type Hit = { ID: string; FirstName: string; LastName: string; Email: string; Picture?: string }
type Hits = { query: string; items: Hit[]; total: number; page: number }

const PAGE = 20
const nameOf = (hit: Hit) => `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim()
const read = (query: string, page: number) => apiGet<OffsetPage<Hit>>(`/api/users?search=${encodeURIComponent(query)}&page=${page}&pageSize=${PAGE}`)

/**
 * A person by name or address: the list under the field shows who fits and reads on while it is scrolled. A full address
 * nobody has gets one more row, the invitation of a new person. The chosen person stands in the field's place. Who may not see users types the address by hand.
 */
export function EmailSuggest({ id, value, onChange, ...aria }: { id: string; value: string; onChange: (value: string) => void } & Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby" | "aria-required">) {
  const t = useT()
  const { can } = useRole()
  const allowed = can("users.read")
  const [hits, setHits] = useState<Hits | null>(null)
  // What was chosen from the list: the list stays closed until the text changes.
  const [chosen, setChosen] = useState<{ value: string; hit: Hit | null } | null>(null)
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
  const choose = (address: string, hit: Hit | null) => { setChosen({ value: address, hit }); onChange(address) }
  // Taking the choice back returns to the empty field, ready to type.
  const box = useRef<HTMLDivElement>(null)
  function clear() { setChosen(null); setHits(null); onChange(""); setTimeout(() => box.current?.querySelector("input")?.focus(), 0) }

  const ready = hits?.query === query
  const known = ready && hits.items.some((hit) => hit.Email.toLowerCase() === query.toLowerCase())
  const invite = ready && !known && EMAIL_RE.test(query)
  const row = "flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
  if (chosen && chosen.value === query) {
    const name = chosen.hit ? nameOf(chosen.hit) : ""
    return <div ref={box}><div id={id} role="group" aria-label={name || chosen.value} className="flex min-w-0 items-center gap-3 rounded-md border border-border bg-card py-1.5 pl-2.5 pr-1.5">
      {chosen.hit ? <Avatar picture={chosen.hit.Picture} firstName={chosen.hit.FirstName} lastName={chosen.hit.LastName} email={chosen.hit.Email} />
        : <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground"><UserPlus className="h-4 w-4" /></span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-foreground">{name || chosen.value}</span>
        <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{chosen.hit ? name && chosen.value : t("admin.events.head.willInvite")}</span>
      </span>
      <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={t("admin.events.head.chooseOther")} onClick={clear}><X aria-hidden="true" className="h-4 w-4" /></Button>
    </div></div>
  }
  return <div ref={box}>
    <Input id={id} type="text" inputMode="email" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} placeholder={allowed ? t("admin.users.search") : undefined} {...aria} />
    {open && <div className="mt-1 rounded-md border border-border bg-popover">
      {!ready ? <LoadingArea compact className="h-24" /> : <>
        {hits.items.length > 0 && <ul aria-label={t("admin.events.head.found")} onScroll={(event) => readOn(event.currentTarget)} className="max-h-48 overflow-y-auto p-1">
          {hits.items.map((hit) => <li key={hit.ID}><button type="button" onClick={() => choose(hit.Email, hit)} className={row}>
            <Avatar picture={hit.Picture} firstName={hit.FirstName} lastName={hit.LastName} email={hit.Email} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm text-foreground">{nameOf(hit) || hit.Email}</span>
              {nameOf(hit) && <span className="truncate text-xs text-muted-foreground">{hit.Email}</span>}
            </span>
          </button></li>)}
        </ul>}
        {invite && <div className={hits.items.length > 0 ? "border-t border-border p-1" : "p-1"}><button type="button" onClick={() => choose(query, null)} className={row}>
          <UserPlus aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate text-sm font-medium text-foreground">{t("admin.events.head.invite", { email: query })}</span>
        </button></div>}
        {!invite && hits.items.length === 0 && <p role="status" className="px-3 py-3 text-sm text-muted-foreground">{t("admin.events.head.nobody")}</p>}
      </>}
    </div>}
  </div>
}
