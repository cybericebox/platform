"use client"

import { Children, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { SaveButton } from "@/components/ui/save-button"
import { useT } from "@/i18n/useT"
import { cn } from "@/utils/cn"
import { LeaveGuard } from "./LeaveGuard"

/**
 * The buttons of a settings card: "Save" and "Cancel" appear with the first change, and leaving with unsaved changes
 * asks. `children` are the card's other actions, always shown.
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
  const shown = dirty || busy
  return (
    <div className={cn("flex flex-wrap items-center gap-3", !shown && Children.toArray(children).length === 0 && "hidden")}>
      <div data-card-save data-shown={shown || undefined} className={shown ? "flex flex-wrap items-center gap-3" : "hidden"}>
        <SaveButton type={submit ? "submit" : "button"} dirty={dirty && canSave} busy={busy} onClick={onSave}>{saveLabel ?? t("admin.settings.save")}</SaveButton>
        <Button type="button" variant="outline" disabled={busy || !dirty} onClick={onCancel}>{t("admin.settings.cancel")}</Button>
      </div>
      {children}
      <LeaveGuard dirty={dirty} />
    </div>
  )
}
