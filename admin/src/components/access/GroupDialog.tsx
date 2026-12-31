"use client"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { errorOr, localizedError } from "@/i18n/apiError"

const GROUP_NAME_TAKEN = 43903

/** Name and description of a group, to create or to rename it. */
export function GroupDialog({ title, submitLabel, busyLabel, initial, onClose, onSubmit }: {
  title: string
  submitLabel: string
  busyLabel: string
  initial?: { Name: string; Description: string }
  onClose: () => void
  onSubmit: (values: { Name: string; Description: string }) => Promise<void>
}) {
  const t = useT()
  const [name, setName] = useState(initial?.Name ?? "")
  const [description, setDescription] = useState(initial?.Description ?? "")
  const [busy, setBusy] = useState(false)
  const [nameError, setNameError] = useState("")
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) { setNameError(t("admin.access.groups.nameRequired")); return }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({ Name: name.trim(), Description: description.trim() })
    } catch (err) {
      if ((err as { code?: number }).code === GROUP_NAME_TAKEN) setNameError(localizedError(err))
      else setError(errorOr(err, t("admin.access.saveError")))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form method="post" noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
          <div className="space-y-1">
            <FieldLabel htmlFor="group-name" required>{t("admin.access.groups.name")}</FieldLabel>
            <Input id="group-name" value={name} maxLength={100} disabled={busy} aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "group-name-error" : undefined}
              onChange={(event) => { setName(event.target.value); setNameError("") }} />
            {nameError && <p id="group-name-error" role="alert" className="text-xs font-medium text-destructive">{nameError}</p>}
          </div>
          <div className="space-y-1">
            <FieldLabel htmlFor="group-description" help={t("admin.access.groups.descriptionHelp")}>{t("admin.access.groups.description")}</FieldLabel>
            <Input id="group-description" value={description} maxLength={300} disabled={busy} onChange={(event) => setDescription(event.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
            <Button type="submit" busy={busy} busyLabel={busyLabel}>{submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
