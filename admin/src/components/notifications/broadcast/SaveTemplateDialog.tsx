"use client"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { ApiError } from "@/api/client"
import { createBroadcastTemplate, TEMPLATE_NAME_MAX, TEMPLATE_NAME_TAKEN } from "@/api/notifications/broadcastTemplates"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { TemplateNameField as SharedNameField } from "@ui/templates/message/TemplateNameField"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { templateInput, templateNameError, type BroadcastMessage } from "./broadcastMessage"

// The error of a template write: a taken name belongs to the name field, everything else to the form.
export function templateSaveError(cause: unknown): { name?: string; form?: string } {
  if (cause instanceof ApiError && cause.code === TEMPLATE_NAME_TAKEN) return { name: t("admin.notif.customTpl.validation.nameTaken") }
  return { form: localizedError(cause) }
}

// The shared name field with the platform's limit.
export function TemplateNameField(props: { id: string; value: string; onChange: (value: string) => void; onBlur?: () => void; error: string }) {
  return <SharedNameField {...props} max={TEMPLATE_NAME_MAX} />
}

// "Save as template" in the composer: asks for a name and stores the message (not the audience) as a template.
export function SaveTemplateDialog({ open, message, onClose }: { open: boolean; message: BroadcastMessage; onClose: () => void }) {
  const t = useT()
  const [name, setName] = useState("")
  const [left, setLeft] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverName, setServerName] = useState<{ name: string; error: string } | null>(null)
  const [formError, setFormError] = useState("")
  const nameError = (left ? templateNameError(name) : "") || (serverName && serverName.name === name ? serverName.error : "")

  function reset() { setName(""); setLeft(false); setServerName(null); setFormError("") }
  function close() { if (saving) return; reset(); onClose() }

  async function save() {
    setLeft(true)
    if (templateNameError(name) || saving) return
    setSaving(true)
    setFormError("")
    try {
      await createBroadcastTemplate(templateInput(name, message))
      toast.success(t("admin.notif.customTpl.saved"))
      setSaving(false)
      reset()
      onClose()
    } catch (cause) {
      const errors = templateSaveError(cause)
      if (errors.name) setServerName({ name, error: errors.name })
      setFormError(errors.form ?? "")
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("admin.notif.customTpl.saveAs.title")}</DialogTitle>
          <DialogDescription>{t("admin.notif.customTpl.saveAs.body")}</DialogDescription>
        </DialogHeader>
        <form method="post" noValidate onSubmit={(event) => { event.preventDefault(); void save() }}>
          <TemplateNameField id="bc-save-template-name" value={name} onChange={setName} onBlur={() => setLeft(true)} error={nameError} />
        </form>
        {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={close}>{t("confirm.cancel")}</Button>
          <Button type="button" busy={saving} busyLabel={t("busy.saving")} onClick={() => void save()}>{t("admin.notif.customTpl.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
