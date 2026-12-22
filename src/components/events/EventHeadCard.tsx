"use client"

import { useState } from "react"
import { setEventHead, type EventHead } from "@/api/events/catalog"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldValidation } from "@/components/ui/field-validation"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { EMAIL_RE } from "@/lib/emailParse"

/** The one owner of the event: who it is (or who is invited). The owner is never changed; while there is none, a
 *  mistyped address of the invitation is corrected. */
export function EventHeadCard({ eventID, head, editable, onChanged }: {
  eventID: string
  head: EventHead | undefined
  editable: boolean
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const owner = head?.Assigned ? head.Email : ""
  const invited = owner ? "" : head?.InvitedEmail ?? ""
  const state = [
    owner ? t("admin.events.head.current", { email: owner }) : invited ? t("admin.events.head.invited", { email: invited }) : t("admin.events.head.none"),
    ...(owner && head?.Inactive ? [t("admin.events.head.inactive")] : []),
  ]
  const action = t(invited ? "admin.events.head.correct" : "admin.events.head.assign")

  function start() { setEmail(invited); setError(""); setOpen(true) }

  async function confirm() {
    setBusy(true)
    setError("")
    try {
      const result = await setEventHead(eventID, email.trim())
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
    {editable && head && !owner && <Button type="button" variant="outline" onClick={start}>{action}</Button>}
    <ConfirmDialog open={open} onCancel={() => setOpen(false)} busy={busy} busyLabel={t("busy.saving")} disabled={!EMAIL_RE.test(email.trim())} error={error}
      title={t(invited ? "admin.events.head.correctTitle" : "admin.events.head.assignTitle")}
      description={t("admin.events.head.assignDescription")}
      confirmLabel={action} onConfirm={() => void confirm()}>
      <div className="space-y-1.5"><label htmlFor="head-email" className="text-sm font-medium">{t("admin.events.head.email")}</label>
        <FieldValidation label={t("admin.events.head.email")} error={email.trim() && !EMAIL_RE.test(email.trim()) ? t("admin.events.head.emailInvalid") : ""}>
          <Input id="head-email" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
        </FieldValidation></div>
    </ConfirmDialog>
  </CardContent></Card>
}
