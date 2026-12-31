"use client"

import { useEffect, useState } from "react"
import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import { listModuleGrants, OWNER_ROLE, type ModuleGrant } from "@/api/exercises/grants"
import { Button } from "@/components/ui/button"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { SharingRow } from "./SharingRow"

const SHOWN = 4

/** A module of an event: its access is the team of the event, nothing to read. */
export function EventAccessCard() {
  const t = useT()
  return <section className="general-section general-access-card" data-saved="" aria-labelledby="general-access">
    <h2 id="general-access" className="general-section-title">{t("exercises.grants.card")}</h2>
    <p className="text-sm text-muted-foreground">{t("exercises.grants.eventTeam")}</p>
  </section>
}
const ROLES = ["module_uses", "catalog_reader", "catalog_editor", "catalog_author", "module_export"]

/**
 * Who has access to a catalog module, on «General»: the author and the people with their levels. Only for who may see
 * it (the server says): nobody else gets the card or the request. With `manage` the first people and the way to the
 * dialog that changes them; without it the whole list and no buttons, but the one that names an author for a module
 * left without (`nameAuthor`). `moduleId` null: a new module, whose access is set after the first save. `locked`: the
 * right is held but asleep until a second factor is added, so nothing is read.
 */
export function AccessCard({ moduleId, version, author = "", locked = false, manage = true, nameAuthor = false, sharing = true, openToAll = false, onClosed, onManage }: {
  moduleId: string | null; version: number
  /** The author's name: shown when the list does not carry it. */
  author?: string; locked?: boolean; manage?: boolean; nameAuthor?: boolean
  /** The «All events» row with its actions: the author's. Without it the card only says whether all events have the module. */
  sharing?: boolean
  openToAll?: boolean
  onClosed?: () => void
  onManage: () => void
}) {
  const t = useT()
  const [rows, setRows] = useState<ModuleGrant[] | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!moduleId || locked) return
    let live = true
    // What is shown stays while it is read again (after the dialog).
    Promise.resolve().then(() => listModuleGrants(moduleId)).then((list) => { if (live) { setRows(list ?? []); setFailed(null) } }, (error) => { if (live) setFailed(error) })
    return () => { live = false }
  }, [moduleId, locked, version, attempt])

  const name = (row: ModuleGrant) => row.SubjectName || row.SubjectEmail || t("exercises.grants.noName")
  const role = (row: ModuleGrant) => row.Role === OWNER_ROLE ? t("exercises.grants.author") : t(`exercises.grants.level.${ROLES.includes(row.Role) ? row.Role : "other"}`)
  const details = (row: ModuleGrant) => row.Role === OWNER_ROLE ? "" : [row.ExpiresAt ? t("exercises.grants.till", { date: new Date(row.ExpiresAt).toLocaleDateString(getLocale()) }) : "",
    row.GrantedByName ? t("exercises.grants.by", { name: row.GrantedByName }) : ""].filter(Boolean).join(" · ")
  // The author first, as in the dialog.
  // With the right asleep the list is not read, and the author is still named.
  const known = locked ? [] : rows
  const own: ModuleGrant[] = author && known && !known.some((row) => row.Role === OWNER_ROLE)
    ? [{ ID: "author", SubjectType: "user", SubjectID: "", SubjectName: author, SubjectEmail: "", Role: OWNER_ROLE, ExpiresAt: null, AttachedEvents: 0, GrantedByName: "", MayShare: false, CanChange: false, CanRemove: false, CanShare: false }] : []
  const sorted = [...own, ...(known ?? [])].sort((a, b) => Number(b.Role === OWNER_ROLE) - Number(a.Role === OWNER_ROLE))
  const shown = manage ? sorted.slice(0, SHOWN) : sorted
  const more = sorted.length - shown.length

  return <section className="general-section general-access-card" aria-labelledby="general-access" data-saved={moduleId ? "" : undefined}>
    <h2 id="general-access" className="general-section-title">{t("exercises.grants.card")}</h2>
    {!moduleId ? <p className="text-xs text-muted-foreground">{t("exercises.grants.afterSave")}</p>
      : <>
        {failed && !known ? <LoadError compact message={t("exercises.grants.loadError")} error={failed} onRetry={() => { setFailed(null); setAttempt((n) => n + 1) }} />
          : !known ? <LoadingArea className="min-h-16" />
          : <ul className="general-people">
            {shown.map((row) => <li key={row.ID}>
              <span className="min-w-0 truncate" data-overflow-tip={name(row)}>{name(row)}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{role(row)}</span>
              {/* read only, nothing else tells it: until when and who gave it */}
              {!manage && details(row) && <span className="basis-full text-xs text-muted-foreground">{details(row)}</span>}
            </li>)}
            {more > 0 && <li><button type="button" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={onManage}>{t("exercises.grants.more", { count: more })}</button></li>}
          </ul>}
        {(manage || nameAuthor) && <Button type="button" variant="outline" className="w-full" onClick={onManage}>{t(manage ? "exercises.grants.manage" : "exercises.grants.nameAuthor")}</Button>}
        {/* shown also while the right to give access sleeps: «All events» is its own step and the server answers for it */}
        {sharing ? <SharingRow moduleId={moduleId} version={version} onClosed={onClosed} />
          : <p className="flex items-center justify-between gap-2 border-t border-border pt-3 text-sm">
            <span>{t("exercises.sharing.allEvents")}</span><span className="text-xs text-muted-foreground">{t(openToAll ? "exercises.grants.opened" : "exercises.grants.closed")}</span>
          </p>}
      </>}
  </section>
}
