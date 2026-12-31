"use client"

import { useEffect, useRef, useState } from "react"
import * as Popover from "@radix-ui/react-popover"
import { Mail, UserPlus, Users, X } from "lucide-react"
import { Avatar } from "@host/components/ui/avatar"
import { Button } from "@host/components/ui/button"
import { Input } from "@host/components/ui/input"
import { LoadingArea } from "@host/components/ui/spinner"
import { useT } from "@host/i18n/useT"
import { FIELD_GAP, FIELD_POPUP } from "../controls/popup"
import { EmptySign } from "@ui/controls/empty-sign"
import { usePopupList } from "./popupList"
import { FULL_EMAIL, lookupPeople, type PersonHint, type PersonPick } from "./lookup"

const nameOf = (hit: PersonHint) => `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim()
/** What else the field can search than people, with its own words; nothing is taken as an address then. */
export type NamedSource = {
  /** A hit with an address is a person: shown with the avatar and the address under the name. */
  find: (query: string) => Promise<{ ID: string; Name: string; Email?: string }[]>
  placeholder: string
  found: string
  nobody: string
  failed: string
  other: string
}

const row = "flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-(--ib-hover) focus-visible:bg-(--ib-hover) focus-visible:outline-none"

/**
 * A person of the platform by a part of the name or by the exact address: the list under the field shows who fits, the
 * chosen person stands in the place of the field. With `invite` a full address nobody has gets one more row, the
 * invitation of a new person. A full address typed and not chosen counts as well. To empty the field, change its `key`.
 */
export function PersonField({ id, invite = false, self, source, disabled = false, autoFocus = false, onChange, ...aria }: {
  id: string
  /** Searches something named (groups) instead of people: the chosen one comes back as `{ UserID: its id }`. */
  source?: NamedSource
  autoFocus?: boolean
  invite?: boolean
  /** The person who fills the form, where they may be chosen: offered first while the empty field has the focus. */
  self?: { ID: string; FirstName: string; LastName: string; Email: string; Picture?: string } | null
  disabled?: boolean
  /** The person named so far; null while nobody is. `name` is for the words about them. */
  onChange: (person: PersonPick | null, name: string) => void
} & Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby" | "aria-required" | "aria-label">) {
  const t = useT()
  const [text, setText] = useState("")
  const [found, setFound] = useState<{ query: string; items: PersonHint[]; failed: boolean } | null>(null)
  const [chosen, setChosen] = useState<{ hit: PersonHint | null; email: string } | null>(null)
  const popup = usePopupList()
  const box = popup.box
  const finder = useRef(source?.find)
  useEffect(() => { finder.current = source?.find })
  const query = text.trim()
  const open = !chosen && query.length >= 2
  // Esc or a press outside puts the list away until the field is used again.
  const [dismissed, setDismissed] = useState(false)
  const [focused, setFocused] = useState(false)
  const offerSelf = !!self && !disabled && !chosen && !query && focused

  useEffect(() => {
    if (!open) return
    let active = true
    const timer = setTimeout(() => {
      ;(finder.current ? finder.current(query).then((named) => named.map(({ ID, Name, Email }): PersonHint => ({ ID, FirstName: Name, LastName: "", EmailHint: Email ?? "" }))) : lookupPeople(query))
        .then((items) => { if (active) setFound({ query, items, failed: false }) })
        .catch(() => { if (active) setFound({ query, items: [], failed: true }) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [open, query])

  /** A choice made from the keyboard leaves it on the chosen person, where the next Enter sends the form. */
  const keep = () => setTimeout(() => box.current?.querySelector<HTMLElement>('[role="group"]')?.focus(), 0)
  // Enter while text is typed never sends the form: it takes the account of exactly this address, else the address itself.
  function takeTyped(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !query) return
    event.preventDefault()
    if (!ready || found.failed || !full) return
    if (exact) choose(exact)
    else if (offer) inviteNew()
    else return
    keep()
  }

  function type(value: string) {
    setText(value)
    setDismissed(false)
    const address = value.trim()
    onChange(!source && FULL_EMAIL.test(address) ? { Email: address } : null, address)
  }
  function choose(hit: PersonHint) { setChosen({ hit, email: hit.EmailHint }); onChange({ UserID: hit.ID }, nameOf(hit) || hit.EmailHint) }
  function inviteNew() { setChosen({ hit: null, email: query }); onChange({ Email: query }, query) }
  /** Taking the choice back returns to the empty field, ready to type. */
  function clear() { setChosen(null); setFound(null); setText(""); onChange(null, ""); setTimeout(() => box.current?.querySelector("input")?.focus(), 0) }

  const ready = found?.query === query
  const full = !source && FULL_EMAIL.test(query)
  // The search also matches names and parts of them, so a lone hit may be somebody else (a display name can hold any
  // address). Only the account whose address is the typed one is it: the server shows that address in full to whoever
  // typed it, and a partly hidden one never counts.
  const exact = ready && full ? found.items.find((hit) => !hit.EmailHint.includes("…") && hit.EmailHint.toLowerCase() === query.toLowerCase()) : undefined
  const offer = invite && ready && !found.failed && full && !exact

  if (chosen) {
    const name = chosen.hit ? nameOf(chosen.hit) : ""
    return <div ref={popup.boxRef}><div id={id} role="group" tabIndex={-1} aria-label={name || chosen.email}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.repeat || event.target !== event.currentTarget) return
        event.preventDefault()
        event.currentTarget.closest("form")?.requestSubmit()
      }}
      className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ib-action)] flex min-w-0 items-center gap-3 rounded-md border border-(--ib-line) bg-(--ib-surface) py-1.5 pl-2.5 pr-1.5">
      {source ? <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-(--ib-line) text-(--ib-dim)"><Users className="h-4 w-4" /></span>
        : chosen.hit ? <Avatar picture={chosen.hit.Picture} firstName={chosen.hit.FirstName} lastName={chosen.hit.LastName} email={chosen.email} />
        : <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-(--ib-line) text-(--ib-dim)"><UserPlus className="h-4 w-4" /></span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-(--ib-ink)">{name || chosen.email}</span>
        <span className="text-xs text-(--ib-dim) [overflow-wrap:anywhere]">{chosen.hit ? name && chosen.email : t("ui.person.willInvite")}</span>
      </span>
      <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={disabled} aria-label={source ? source.other : t("ui.person.other")} onClick={clear}><X aria-hidden="true" className="h-4 w-4" /></Button>
    </div></div>
  }
  const listed = !dismissed && (open || offerSelf)
  return <div ref={popup.boxRef} onFocus={() => setFocused(true)} onBlur={(event) => { if (!popup.inside(event.relatedTarget)) setFocused(false) }}>
    {/* The list lies over what is around the field and moves nothing (see usePopupList). */}
    <Popover.Root open={listed} onOpenChange={(next) => { if (!next) setDismissed(true) }}>
    <Popover.Anchor asChild><div><Input id={id} autoFocus={autoFocus} type="text" inputMode="email" autoComplete="off" disabled={disabled} value={text} onChange={(event) => type(event.target.value)} onFocus={() => setDismissed(false)} onKeyDown={(event) => { popup.fromField(event); if (!event.defaultPrevented) takeTyped(event) }} placeholder={source ? source.placeholder : t("ui.person.search")} {...aria} /></div></Popover.Anchor>
    <Popover.Portal container={popup.container}>
    <Popover.Content {...popup.list} role="presentation" align="start" sideOffset={FIELD_GAP} collisionPadding={8} onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
      onInteractOutside={(event) => { if (box.current?.contains(event.target as Node)) event.preventDefault() }}
      className={`z-(--ib-z-popover,80) max-h-[var(--radix-popover-content-available-height)] w-[var(--radix-popover-trigger-width)] overflow-y-auto ${FIELD_POPUP}`}>
    {offerSelf && <div className="p-1">
      {/* The pointer keeps the focus in the field, so the row is still there when it is clicked. */}
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { choose({ ID: self.ID, FirstName: self.FirstName, LastName: self.LastName, Picture: self.Picture, EmailHint: self.Email }); keep() }} className={row}>
        <Avatar picture={self.Picture} firstName={self.FirstName} lastName={self.LastName} email={self.Email} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm text-(--ib-ink)">{t("ui.person.me", { name: nameOf({ ...self, EmailHint: self.Email }) || self.Email })}</span>
          {nameOf({ ...self, EmailHint: self.Email }) && <span className="truncate text-xs text-(--ib-dim)">{self.Email}</span>}
        </span>
      </button>
    </div>}
    {open && <div>
      {!ready ? <LoadingArea compact className="h-24" /> : <>
        {found.items.length > 0 && <ul aria-label={source ? source.found : t("ui.person.found")} className="max-h-56 overflow-y-auto p-1">
          {found.items.map((hit) => <li key={hit.ID}><button type="button" onClick={() => choose(hit)} className={row}>
            {source && !hit.EmailHint ? <Users aria-hidden="true" className="h-4 w-4 shrink-0 text-(--ib-dim)" /> : <Avatar picture={hit.Picture} firstName={hit.FirstName} lastName={hit.LastName} email={hit.EmailHint} />}
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm text-(--ib-ink)">{nameOf(hit) || hit.EmailHint}</span>
              {nameOf(hit) && <span className="truncate text-xs text-(--ib-dim)">{hit.EmailHint}</span>}
            </span>
          </button></li>)}
        </ul>}
        {/* Enter takes this row, so it is drawn as the one that stands chosen. */}
        {offer && <div className="p-1"><button type="button" onClick={inviteNew} className={`${row} bg-(--ib-hover)`}>
          <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-(--ib-dim)" /><span className="min-w-0 truncate text-sm font-medium text-(--ib-ink)">{t("ui.person.invite", { email: query })}</span>
        </button></div>}
        {!offer && found.items.length === 0 && <EmptySign search kind={source ? "group" : "person"} className="py-5" title={source ? (found.failed ? source.failed : source.nobody) : t(found.failed ? "ui.person.failed" : full ? "ui.person.noAccount" : "ui.person.nobody")} hint={found.failed || full || source ? undefined : t("ui.person.hint")} />}
      </>}
    </div>}
    </Popover.Content>
    </Popover.Portal>
    </Popover.Root>
  </div>
}
