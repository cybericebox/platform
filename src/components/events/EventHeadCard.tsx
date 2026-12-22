"use client"

import { useState } from "react"
import { setEventHead, type EventHead } from "@/api/events/catalog"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldValidation } from "@/components/ui/field-validation"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { EMAIL_RE } from "@/lib/emailParse"

/** The one head of the event: who it is (or who is invited), and the appointment of another one. */
export function EventHeadCard({ eventID, head, editable, onChanged }: {
  eventID: string
  head: EventHead | undefined
  editable: boolean
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [reason, setReason] = useState("")
  const [keep, setKeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const current = head?.Assigned ? head.Email : ""
  const state = [
    current ? t("admin.events.head.current", { email: current }) : t("admin.events.head.none"),
    ...(head?.InvitedEmail ? [t("admin.events.head.invited", { email: head.InvitedEmail })] : []),
    ...(head?.Inactive ? [t("admin.events.head.inactive")] : []),
  ]
  const ready = EMAIL_RE.test(email.trim()) && reason.trim() !== ""

  function start() { setEmail(""); setReason(""); setKeep(false); setError(""); setOpen(true) }

  async function confirm() {
    setBusy(true)
    setError("")
    try {
      const result = await setEventHead(eventID, { Email: email.trim(), KeepPrevious: keep, Reason: reason.trim() })
      setOpen(false)
      toast.success(t(result.Pending ? "admin.events.head.invitedToast" : "admin.events.head.changedToast", { email: result.Email }))
      onChanged()
    } catch (cause) {
      setError(localizedError(cause))
    } finally {
      setBusy(false)
    }
  }

  return <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5" data-testid="event-head">
    <div className="min-w-0">
      <h2 className="text-base font-semibold text-foreground">{t("admin.events.head.title")}</h2>
      {state.map((line) => <p key={line} className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{line}</p>)}
    </div>
    {editable && <Button type="button" variant="outline" onClick={start}>{t(current ? "admin.events.head.change" : "admin.events.head.assign")}</Button>}
    <ConfirmDialog open={open} onCancel={() => setOpen(false)} busy={busy} busyLabel={t("busy.saving")} disabled={!ready} error={error}
      title={t(current ? "admin.events.head.changeTitle" : "admin.events.head.assignTitle")}
      description={current ? t("admin.events.head.changeDescription", { email: current }) : t("admin.events.head.assignDescription")}
      confirmLabel={t(current ? "admin.events.head.change" : "admin.events.head.assign")} onConfirm={() => void confirm()}>
      <div className="space-y-3">
        <div className="space-y-1.5"><label htmlFor="head-email" className="text-sm font-medium">{t("admin.events.head.email")}</label>
          <FieldValidation label={t("admin.events.head.email")} error={email.trim() && !EMAIL_RE.test(email.trim()) ? t("admin.events.head.emailInvalid") : ""}>
            <Input id="head-email" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
          </FieldValidation></div>
        <div className="space-y-1.5"><label htmlFor="head-reason" className="text-sm font-medium">{t("admin.events.head.reason")}</label>
          <Textarea id="head-reason" rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
        {current && <div className="flex items-center gap-2"><Switch id="head-keep" checked={keep} onCheckedChange={setKeep} />
          <label htmlFor="head-keep" className="cursor-pointer select-none text-sm">{t("admin.events.head.keep", { email: current })}</label></div>}
      </div>
    </ConfirmDialog>
  </CardContent></Card>
}
