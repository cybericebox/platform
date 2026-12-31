"use client"

import { useEffect, useRef, useState } from "react"
import * as Popover from "@radix-ui/react-popover"
import { X } from "lucide-react"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import { Input } from "@host/components/ui/input"
import { useT } from "@host/i18n/useT"
import { CheckChoice } from "../table/dot-choice"
import { FIELD_GAP, FIELD_POPUP } from "../controls/popup"
import { EmptySign } from "@ui/controls/empty-sign"
import { usePopupList } from "./popupList"

export type PickedPerson = { id: string; name: string; email: string }

/**
 * Several people in one standard field (page standard 16.8): the list under the field has a checkbox for each;
 * the chosen ones stand above the field and are taken back there.
 */
export function PeopleField({ value, onChange, search, keyOf = (person) => person.id, maxSelected, showSelected = true, side = "bottom" }: {
  value: PickedPerson[]
  onChange: (people: PickedPerson[]) => void
  /** The people who fit the typed text; the first ones for an empty text. */
  search: (query: string) => Promise<PickedPerson[]>
  /** What makes two rows one choice; an empty key cannot be chosen. */
  keyOf?: (person: PickedPerson) => string
  maxSelected?: number
  showSelected?: boolean
  /** "top" in a dialog whose buttons stand right under the field, so the list does not cover them. */
  side?: "top" | "bottom"
}) {
  const t = useT()
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<{ query: string; items: PickedPerson[] } | null>(null)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const { boxRef, container, inside, fromField, list } = usePopupList()
  const query = text.trim()
  const find = useRef(search)
  useEffect(() => { find.current = search })

  useEffect(() => {
    if (!open) return
    let active = true
    const timer = setTimeout(() => {
      find.current(query)
        .then((items) => { if (active) { setFound({ query, items }); setFailed(null) } })
        .catch((cause) => { if (active) setFailed({ cause }) })
    }, query ? 250 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [open, query, reload])

  const chosen = new Set(value.map(keyOf))
  function toggle(person: PickedPerson) {
    const key = keyOf(person)
    if (!key) return
    onChange(chosen.has(key) ? value.filter((item) => keyOf(item) !== key) : [...value, person])
  }

  return <div ref={boxRef} className="flex flex-col gap-2" onBlur={(event) => { if (event.relatedTarget && !inside(event.relatedTarget)) setOpen(false) }}>
    {showSelected && value.length > 0 && <ul className="flex flex-wrap gap-2" aria-label={t("ui.notif.broadcast.users.selected", { count: value.length })}>
      {value.map((person) => <li key={person.id} className="inline-flex items-center gap-1 rounded-full border border-(--ib-line) bg-(--ib-soft) py-0.5 pl-3 pr-1 text-sm text-(--ib-ink)">
        <span>{person.name}</span>
        <button type="button" aria-label={t("ui.notif.broadcast.users.removeNamed", { name: person.name })} onClick={() => onChange(value.filter((item) => item.id !== person.id))} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-(--ib-dim) hover:text-(--ib-ink) focus-visible:outline-2 focus-visible:outline-primary"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
      </li>)}
    </ul>}
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild><div><Input type="text" autoComplete="off" value={text} aria-label={t("ui.notif.broadcast.users.search")} placeholder={t("ui.person.search")}
        onChange={(event) => { setText(event.target.value); setOpen(true) }} onClick={() => setOpen(true)} onKeyDown={(event) => { fromField(event); if (event.key === "Enter") event.preventDefault(); if (event.key === "ArrowDown") setOpen(true) }} /></div></Popover.Anchor>
      <Popover.Portal container={container}>
      <Popover.Content {...list} role="presentation" side={side} align="start" sideOffset={FIELD_GAP} collisionPadding={8} onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => { if (inside(event.target as Node)) event.preventDefault() }}
        className={`z-(--ib-z-popover,80) max-h-[min(20rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] overflow-y-auto p-1 ${FIELD_POPUP}`}>
        {failed ? <LoadError compact message={t("ui.notif.broadcast.users.loadError")} error={failed.cause} onRetry={() => { setFailed(null); setReload((n) => n + 1) }} />
          : found?.query !== query ? <LoadingArea compact className="h-24" />
          : found.items.length === 0 ? <EmptySign search kind="person" className="py-5" title={t("ui.person.nobody")} hint={t("ui.person.hint")} />
          : <ul>{found.items.map((person) => {
              const key = keyOf(person)
              const checked = chosen.has(key)
              return <li key={person.id}><CheckChoice checked={checked} disabled={!key || (!checked && maxSelected !== undefined && chosen.size >= maxSelected)} onPick={() => toggle(person)}
                label={<><span className="block truncate">{person.name}</span>{person.email && person.email !== person.name && <span className="block truncate text-xs text-(--ib-dim)">{person.email}</span>}</>} /></li>
            })}</ul>}
      </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </div>
}
