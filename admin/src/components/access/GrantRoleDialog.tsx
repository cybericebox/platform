"use client"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { giveRole } from "@/api/access"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { SelectMenu } from "@ui/controls/select-menu"
import { toast } from "@/components/ui/toast"
import { errorOr, localizedError } from "@/i18n/apiError"
import type { useAccess } from "@/lib/access"
import { roleName, sortRoles } from "@/lib/accessModel"

const END_IN_PAST = 24217

/** One role on everything, with an end if it is wanted. */
export function GrantRoleDialog({ subject, roles, onClose, onGiven }: {
  subject: { type: "user" | "group"; id: string }
  roles: ReturnType<typeof useAccess>["roles"]
  onClose: () => void
  onGiven: () => void
}) {
  const t = useT()
  const [role, setRole] = useState("")
  const [until, setUntil] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [untilError, setUntilError] = useState("")

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!role || busy) return
    if (until && new Date(until).getTime() <= Date.now()) { setUntilError(t("admin.access.grants.untilPast")); return }
    setBusy(true)
    setError(null)
    try {
      await giveRole({ SubjectType: subject.type, SubjectID: subject.id, Role: role, ExpiresAt: until ? new Date(until).toISOString() : null })
      toast.success(t("admin.access.grants.given"))
      onGiven()
    } catch (err) {
      if ((err as { code?: number }).code === END_IN_PAST) setUntilError(localizedError(err))
      else setError(errorOr(err, t("admin.access.saveError")))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t("admin.access.grants.add")}</DialogTitle></DialogHeader>
        <form method="post" noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
          <div className="space-y-1">
            <FieldLabel required>{t("admin.access.grants.role")}</FieldLabel>
            <SelectMenu ariaLabel={t("admin.access.grants.role")} value={role} onChange={setRole} disabled={busy} className="w-full" placeholder={t("admin.access.grants.choose")}
              options={sortRoles(roles)
                .map((r) => ({ value: r.Key, label: roleName(r.Key, r.Name), group: t(`admin.access.scope.${r.Kind}`) }))} />
          </div>
          <div className="space-y-1">
            <FieldLabel help={t("admin.access.grants.untilHelp")}>{t("admin.access.grants.until")}</FieldLabel>
            <DateTimePicker value={until} onChange={(value) => { setUntil(value); setUntilError("") }} allowClear disabled={busy} aria-label={t("admin.access.grants.until")}
              aria-invalid={!!untilError || undefined} aria-describedby={untilError ? "grant-until-error" : undefined} />
            {untilError && <p id="grant-until-error" role="alert" className="text-xs font-medium text-destructive">{untilError}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
            <Button type="submit" disabled={!role} busy={busy} busyLabel={t("busy.adding")}>{t("admin.access.grants.give")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
