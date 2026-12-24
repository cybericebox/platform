"use client"

import { useEffect, useRef, useState } from "react"
import { UserPlus, X } from "lucide-react"
import { lookupPeople, type PersonHint, type PersonPick } from "@/api/people"
import { Avatar } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { LoadingArea } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { EMAIL_RE } from "@/lib/emailParse"

const nameOf = (hit: PersonHint) => `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim()
const row = "flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"

/**
 * A person of the platform by a part of the name or by the exact address: the list under the field shows who fits, the
 * chosen person stands in the place of the field. With `invite` a full address nobody has gets one more row, the
 * invitation of a new person. A full address typed and not chosen counts as well. To empty the field, change its `key`.
 */
export function PersonField({ id, invite = false, disabled = false, onChange, ...aria }: {
  id: string
  invite?: boolean
  disabled?: boolean
  /** The person named so far; null while nobody is. `name` is for the words about them. */
  onChange: (person: PersonPick | null, name: string) => void
} & Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby" | "aria-required" | "aria-label">) {
  const t = useT()
  const [text, setText] = useState("")
  const [found, setFound] = useState<{ query: string; items: PersonHint[]; failed: boolean } | null>(null)
  const [chosen, setChosen] = useState<{ hit: PersonHint | null; email: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const query = text.trim()
  const open = !chosen && query.length >= 2

  useEffect(() => {
    if (!open) return
    let active = true
    const timer = setTimeout(() => {
      lookupPeople(query)
        .then((items) => { if (active) setFound({ query, items, failed: false }) })
        .catch(() => { if (active) setFound({ query, items: [], failed: true }) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [open, query])

  function type(value: string) {
    setText(value)
    const address = value.trim()
    onChange(EMAIL_RE.test(address) ? { Email: address } : null, address)
  }
  function choose(hit: PersonHint) { setChosen({ hit, email: hit.EmailHint }); onChange({ UserID: hit.ID }, nameOf(hit) || hit.EmailHint) }
  function inviteNew() { setChosen({ hit: null, email: query }); onChange({ Email: query }, query) }
  /** Taking the choice back returns to the empty field, ready to type. */
  function clear() { setChosen(null); setFound(null); setText(""); onChange(null, ""); setTimeout(() => box.current?.querySelector("input")?.focus(), 0) }

  if (chosen) {
    const name = chosen.hit ? nameOf(chosen.hit) : ""
    return <div ref={box}><div id={id} role="group" aria-label={name || chosen.email} className="flex min-w-0 items-center gap-3 rounded-md border border-border bg-card py-1.5 pl-2.5 pr-1.5">
      {chosen.hit ? <Avatar picture={chosen.hit.Picture} firstName={chosen.hit.FirstName} lastName={chosen.hit.LastName} email={chosen.email} />
        : <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground"><UserPlus className="h-4 w-4" /></span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-foreground">{name || chosen.email}</span>
        <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{chosen.hit ? name && chosen.email : t("ui.person.willInvite")}</span>
      </span>
      <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={disabled} aria-label={t("ui.person.other")} onClick={clear}><X aria-hidden="true" className="h-4 w-4" /></Button>
    </div></div>
  }
  const ready = found?.query === query
  const full = EMAIL_RE.test(query)
  const offer = invite && ready && !found.failed && full && found.items.length === 0
  return <div ref={box}>
    <Input id={id} type="text" inputMode="email" autoComplete="off" disabled={disabled} value={text} onChange={(event) => type(event.target.value)} placeholder={t("ui.person.search")} {...aria} />
    {open && <div className="mt-1 rounded-md border border-border bg-popover">
      {!ready ? <LoadingArea compact className="h-24" /> : <>
        {found.items.length > 0 && <ul aria-label={t("ui.person.found")} className="max-h-56 overflow-y-auto p-1">
          {found.items.map((hit) => <li key={hit.ID}><button type="button" onClick={() => choose(hit)} className={row}>
            <Avatar picture={hit.Picture} firstName={hit.FirstName} lastName={hit.LastName} email={hit.EmailHint} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm text-foreground">{nameOf(hit) || hit.EmailHint}</span>
              {nameOf(hit) && <span className="truncate text-xs text-muted-foreground">{hit.EmailHint}</span>}
            </span>
          </button></li>)}
        </ul>}
        {offer && <div className="p-1"><button type="button" onClick={inviteNew} className={row}>
          <UserPlus aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate text-sm font-medium text-foreground">{t("ui.person.invite", { email: query })}</span>
        </button></div>}
        {!offer && found.items.length === 0 && <p role="status" className="px-3 py-3 text-sm text-muted-foreground">{t(found.failed ? "ui.person.failed" : full ? "ui.person.noAccount" : "ui.person.nobody")}</p>}
      </>}
    </div>}
  </div>
}
