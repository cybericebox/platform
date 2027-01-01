"use client"
import { unglue } from "@ui/i18n/shortWords"
import { useT } from "@/i18n/useT"
import { useRef, useState } from "react"
import { createRole, giveRole, type AccessRole, type RoleKind } from "@/api/access"
import { RightsPicker } from "@/components/access/RightsPicker"
import { UserPicker, type PickedUser } from "@/components/notifications/broadcast/UserPicker"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { Segmented } from "@/components/ui/segmented"
import { toast } from "@/components/ui/toast"
import { Wizard, type WizardStep } from "@/components/ui/wizard"
import { errorOr, localizedError } from "@/i18n/apiError"
import { useAccess } from "@/lib/access"
import { fitsKind, roleName } from "@/lib/accessModel"

const KINDS: RoleKind[] = ["platform", "event", "module"]
export const ROLE_NAME_TAKEN = 44203

/** A new role: its name and what it acts on, its rights, and who gets it at once. `source` starts it as a copy. */
export function RoleWizard({ source, onClose, onCreated }: { source?: AccessRole; onClose: () => void; onCreated: (key: string) => void }) {
  const t = useT()
  const { rights, held, has } = useAccess()
  const [name, setName] = useState(() => source ? unglue(t("admin.access.roles.copyName", { name: roleName(source.Key, source.Name) })) : "")
  const [nameError, setNameError] = useState("")
  const [kind, setKind] = useState<RoleKind>(source?.Kind ?? "platform")
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(source?.Rights ?? []))
  const [people, setPeople] = useState<PickedUser[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What is already done: a second try after a failure goes on from there.
  const done = useRef<{ key: string; people: Set<string> }>({ key: "", people: new Set() })

  async function create() {
    setBusy(true)
    setError(null)
    try {
      if (!done.current.key) done.current.key = (await createRole({ Name: name.trim(), Description: source?.Description ?? "", Kind: kind, Rights: rights.filter((r) => chosen.has(r.Right) && fitsKind(r, kind)).map((r) => r.Right) })).Key
      const key = done.current.key
      for (const person of people) if (!done.current.people.has(person.id)) {
        await giveRole({ SubjectType: "user", SubjectID: person.id, Role: key, ExpiresAt: null })
        done.current.people.add(person.id)
      }
      toast.success(t("admin.access.roles.created"))
      onCreated(key)
    } catch (err) {
      setBusy(false)
      if ((err as { code?: number }).code === ROLE_NAME_TAKEN) { setNameError(localizedError(err)); return "name" }
      setError(done.current.key ? t("admin.access.roles.partly", { error: errorOr(err, t("admin.access.saveError")) }) : errorOr(err, t("admin.access.saveError")))
    }
  }

  const steps: WizardStep[] = [
    { key: "name", title: t("admin.access.roles.name"), check: () => { if (name.trim()) return true; setNameError(t("admin.access.roles.nameRequired")); return false },
      content: <div data-wizard-fit className="grid max-w-md gap-4">
        <div className="space-y-1">
          <FieldLabel htmlFor="new-role-name" required>{t("admin.access.roles.name")}</FieldLabel>
          <Input id="new-role-name" autoFocus value={name} maxLength={100} aria-required disabled={busy} aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "new-role-name-error" : undefined}
            onChange={(event) => { setName(event.target.value); setNameError("") }} />
          {nameError && <p id="new-role-name-error" role="alert" className="text-xs font-medium text-destructive">{nameError}</p>}
        </div>
        <div className="space-y-1">
          <FieldLabel required help={t("admin.access.roles.kindHelp")}>{t("admin.access.roles.kind")}</FieldLabel>
          <Segmented<RoleKind> label={t("admin.access.roles.kind")} value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k, label: t(`admin.access.kind.${k}`) }))} />
        </div>
      </div> },
    { key: "rights", title: t("admin.access.tab.rights"), content: <RightsPicker key={kind} kind={kind} catalogue={rights} chosen={chosen} held={held} readOnly={busy} onChange={setChosen} /> },
    ...(has("roles.grant") && has("users.view") ? [{ key: "people", title: t("admin.access.roles.holders"), content: <div data-wizard-fit><UserPicker side="top" value={people} onChange={setPeople} /></div> }] : []),
  ]
  return <Wizard title={t("admin.access.roles.newTitle")} steps={steps} submitLabel={t("admin.access.roles.create")} busy={busy} busyLabel={t("busy.creating")} error={error}
    dirty={name !== (source ? unglue(t("admin.access.roles.copyName", { name: roleName(source.Key, source.Name) })) : "") || kind !== (source?.Kind ?? "platform") || people.length > 0 || chosen.size !== (source?.Rights.length ?? 0) || !!source?.Rights.some((right) => !chosen.has(right))}
    onSubmit={create} onClose={() => { if (done.current.key) onCreated(done.current.key); else onClose() }} />
}
