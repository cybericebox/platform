"use client"

import { Children, useContext, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { SaveButton } from "@/components/ui/save-button"
import { useT } from "@/i18n/useT"
import { cn } from "@/utils/cn"
import { LeaveGuard } from "./LeaveGuard"
import { SettingsSave } from "./settingsSave"

/**
 * The buttons of a settings card: "Save" and "Cancel" appear with the first change, and leaving with unsaved changes
 * asks. `children` are the card's other actions, always shown. On a settings page "Save" and "Cancel" stand in the page head
 * instead, one for all the cards.
 */
export function CardActions({ dirty, busy = false, canSave = true, submit = false, saveLabel, onSave, onCancel, children }: {
  dirty: boolean
  busy?: boolean
  /** False while the changed form cannot be saved yet: "Save" shows disabled. */
  canSave?: boolean
  /** "Save" submits the form around it. */
  submit?: boolean
  saveLabel?: string
  onSave?: () => void
  onCancel: () => void
  children?: ReactNode
}) {
  const t = useT()
  const tell = useContext(SettingsSave)
  const id = useId()
  const latest = useRef({ onSave, onCancel })
  useLayoutEffect(() => { latest.current = { onSave, onCancel } })
  useEffect(() => {
    if (!tell) return
    tell(id, { dirty, busy, canSave, save: () => latest.current.onSave?.(), cancel: () => latest.current.onCancel() })
    return () => tell(id, null)
  }, [tell, id, dirty, busy, canSave])
  const shown = !tell && (dirty || busy)
  return (
    <div className={cn("flex flex-wrap items-center gap-3", !shown && Children.toArray(children).length === 0 && "hidden")}>
      {!tell && <div data-card-save data-shown={shown || undefined} className={shown ? "flex flex-wrap items-center gap-3" : "hidden"}>
        <SaveButton type={submit ? "submit" : "button"} dirty={dirty && canSave} busy={busy} onClick={onSave}>{saveLabel ?? t("admin.settings.save")}</SaveButton>
        <Button type="button" variant="outline" disabled={busy || !dirty} onClick={onCancel}>{t("admin.settings.cancel")}</Button>
      </div>}
      {children}
      <LeaveGuard dirty={dirty} />
    </div>
  )
}
