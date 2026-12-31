"use client"

import { Button } from "@/components/ui/button"
import { SaveButton } from "@/components/ui/save-button"
import { OnChange } from "@ui/page/OnChange"
import { useT } from "@/i18n/useT"
import { LeaveGuard } from "./LeaveGuard"

/** "Save" and "Cancel" of one settings card, at the right of its name; leaving with unsaved changes asks. */
export function CardActions({ dirty, busy = false, canSave = true, saveLabel, onSave, onCancel }: {
  dirty: boolean
  busy?: boolean
  /** False while the changed form cannot be saved yet: "Save" shows disabled. */
  canSave?: boolean
  saveLabel?: string
  onSave: () => void
  onCancel: () => void
}) {
  const t = useT()
  return <>
    <OnChange dirty={dirty || busy}>
      <SaveButton type="button" dirty={dirty && canSave} busy={busy} onClick={onSave}>{saveLabel ?? t("admin.settings.save")}</SaveButton>
      <Button type="button" variant="outline" disabled={busy || !dirty} onClick={onCancel}>{t("admin.settings.cancel")}</Button>
    </OnChange>
    <LeaveGuard dirty={dirty} />
  </>
}
