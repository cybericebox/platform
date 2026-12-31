"use client"
import { useT } from "@/i18n/useT"
import { useRef, useState } from "react"
import { addMember, createGroup, giveRole } from "@/api/access"
import { RolePicker } from "@/components/access/RolePicker"
import { UserPicker, type PickedUser } from "@/components/notifications/broadcast/UserPicker"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { Wizard, type WizardStep } from "@/components/ui/wizard"
import { errorOr, localizedError } from "@/i18n/apiError"
import { useAccess } from "@/lib/access"

const GROUP_NAME_TAKEN = 43903

/** A new group with everything it needs at once: its name, what it may do and who is in it. */
export function GroupWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (groupID: string) => void }) {
  const t = useT()
  const { has } = useAccess()
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [nameError, setNameError] = useState("")
  const [roles, setRoles] = useState<string[]>([])
  const [people, setPeople] = useState<PickedUser[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What is already done: a second try after a failure goes on from there instead of creating the group again.
  const done = useRef<{ groupID: string; steps: Set<string> }>({ groupID: "", steps: new Set() })

  async function create() {
    setBusy(true)
    setError(null)
    const once = async (step: string, work: () => Promise<unknown>) => { if (!done.current.steps.has(step)) { await work(); done.current.steps.add(step) } }
    try {
      if (!done.current.groupID) done.current.groupID = (await createGroup({ Name: name.trim(), Description: description.trim() })).ID
      const groupID = done.current.groupID
      for (const role of roles) await once(`role:${role}`, () => giveRole({ SubjectType: "group", SubjectID: groupID, Role: role, ExpiresAt: null }))
      for (const person of people) await once(`person:${person.id}`, () => addMember(groupID, person.id))
      toast.success(t("admin.access.groups.created"))
      onCreated(groupID)
    } catch (err) {
      setBusy(false)
      if ((err as { code?: number }).code === GROUP_NAME_TAKEN) { setNameError(localizedError(err)); return "name" }
      setError(done.current.groupID ? t("admin.access.groups.partly", { error: errorOr(err, t("admin.access.saveError")) }) : errorOr(err, t("admin.access.saveError")))
    }
  }

  const steps: WizardStep[] = [
    { key: "name", title: t("admin.access.groups.name"), check: () => { if (name.trim()) return true; setNameError(t("admin.access.groups.nameRequired")); return false },
      content: <div data-wizard-fit className="grid max-w-md gap-4">
        <div className="space-y-1">
          <FieldLabel htmlFor="new-group-name" required>{t("admin.access.groups.name")}</FieldLabel>
          <Input id="new-group-name" autoFocus value={name} maxLength={120} aria-required disabled={busy} aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "new-group-name-error" : undefined}
            onChange={(event) => { setName(event.target.value); setNameError("") }} />
          {nameError && <p id="new-group-name-error" role="alert" className="text-xs font-medium text-destructive">{nameError}</p>}
        </div>
        <div className="space-y-1">
          <FieldLabel htmlFor="new-group-description" help={t("admin.access.groups.descriptionHelp")}>{t("admin.access.groups.description")}</FieldLabel>
          <Input id="new-group-description" value={description} maxLength={300} disabled={busy} onChange={(event) => setDescription(event.target.value)} />
        </div>
      </div> },
    ...(has("roles.grant") ? [{ key: "roles", title: t("admin.access.tab.rights"), content: <div data-wizard-fit><RolePicker value={roles} onChange={setRoles} /></div> }] : []),
    ...(has("users.view") ? [{ key: "people", title: t("admin.access.groups.members"), content: <div data-wizard-fit><UserPicker side="top" value={people} onChange={setPeople} /></div> }] : []),
  ]
  return <Wizard title={t("admin.access.groups.newTitle")} steps={steps} submitLabel={t("admin.access.groups.create")} busy={busy} busyLabel={t("busy.creating")} error={error} dirty={!!(name || description || roles.length || people.length)}
    onSubmit={create} onClose={() => { if (done.current.groupID) onCreated(done.current.groupID); else onClose() }} />
}
