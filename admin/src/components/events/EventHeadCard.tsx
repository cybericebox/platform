"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { setEventHead, type EventHead } from "@/api/events/catalog"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldLabel } from "@/components/ui/field-label"
import type { PersonPick } from "@/api/people"
import { PersonField } from "@/components/people/PersonField"
import { PersonRow, usePersonByEmail } from "@/components/users/PersonRow"
import { Textarea } from "@ui/controls/textarea"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { useRole } from "@/lib/useRole"

/** The one owner of the event: who it is (or who is invited), and the appointment of another one. */
export function EventHeadCard({ eventID, head, editable, onChanged }: {
  eventID: string
  head: EventHead | undefined
  editable: boolean
  onChanged: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [person, setPerson] = useState<{ pick: PersonPick; name: string } | null>(null)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const current = head?.Assigned ? head.Email : ""
  const { can, me } = useRole()
  const account = usePersonByEmail(current, can("users.read"))
  const state = [
    ...(current ? [] : [t("admin.events.head.none")]),
    ...(head?.InvitedEmail ? [t("admin.events.head.invited", { email: head.InvitedEmail })] : []),
    ...(head?.Inactive ? [t("admin.events.head.inactive")] : []),
  ]
  const ready = person !== null && reason.trim() !== ""

  function start() { setPerson(null); setReason(""); setError(""); setOpen(true) }

  async function confirm() {
    if (!person) return
    setBusy(true)
    setError("")
    try {
      const result = await setEventHead(eventID, { ...person.pick, Reason: reason.trim() })
      setOpen(false)
      toast.success(t(result.Pending ? "admin.events.head.invitedToast" : "admin.events.head.changedToast", { email: person.name }))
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
      {head && current && <div className="mt-2"><PersonRow link person={account ?? { Email: head.Email, FirstName: head.FirstName, LastName: head.LastName }} /></div>}
      {state.map((line) => <p key={line} className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{line}</p>)}
    </div>
    {editable && <Button type="button" variant="outline" onClick={start}>{t(current ? "admin.events.head.change" : "admin.events.head.assign")}</Button>}
    <ConfirmDialog open={open} onCancel={() => setOpen(false)} busy={busy} busyLabel={t("busy.saving")} disabled={!ready} error={error}
      title={t(current ? "admin.events.head.changeTitle" : "admin.events.head.assignTitle")}
      description={current ? t("admin.events.head.changeDescription", { email: current }) : t("admin.events.head.assignDescription")}
      confirmLabel={t(current ? "admin.events.head.change" : "admin.events.head.assign")} onConfirm={() => void confirm()}>
      <div className="space-y-3">
        <div className="space-y-1"><FieldLabel htmlFor="head-email" required help={t("admin.events.head.emailHelp")}>{t("admin.events.head.email")}</FieldLabel>
          <PersonField id="head-email" invite self={me?.Email && me.Email.toLowerCase() !== current?.toLowerCase() ? me : null} aria-required onChange={(pick, name) => setPerson(pick && { pick, name })} /></div>
        <div className="space-y-1"><FieldLabel htmlFor="head-reason" required help={t("admin.events.head.reasonHelp")}>{t("admin.events.head.reason")}</FieldLabel>
          <Textarea id="head-reason" aria-required rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
      </div>
    </ConfirmDialog>
  </CardContent></Card>
}
