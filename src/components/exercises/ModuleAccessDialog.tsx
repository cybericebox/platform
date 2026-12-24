"use client"

import { useState } from "react"
import { Users, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Segmented } from "@/components/ui/segmented"
import { SelectMenu } from "@/components/ui/select-menu"
import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"

// DRAFT for the owner's review: sample data in the shape of the grants API, no requests yet.
// The roles a person can be given; module_owner is the author and is only shown.
const ROLES = ["module_uses", "catalog_reader", "catalog_editor"] as const
type Role = (typeof ROLES)[number]
type Grant = {
  ID: string
  SubjectType: "user" | "group"
  SubjectName: string
  SubjectEmail: string
  Role: Role | "module_owner"
  ExpiresAt: string | null
  /** In how many events this person (or this group) added the module. */
  AttachedEvents: number
}

const SAMPLE: Grant[] = [
  { ID: "0", SubjectType: "user", SubjectName: "Ірина Бондар", SubjectEmail: "iryna.bondar@example.test", Role: "module_owner", ExpiresAt: null, AttachedEvents: 1 },
  { ID: "1", SubjectType: "user", SubjectName: "Олена Коваль", SubjectEmail: "olena.koval@example.test", Role: "module_uses", ExpiresAt: null, AttachedEvents: 3 },
  { ID: "2", SubjectType: "user", SubjectName: "Андрій Мельник", SubjectEmail: "andrii.melnyk@example.test", Role: "catalog_editor", ExpiresAt: null, AttachedEvents: 0 },
  { ID: "3", SubjectType: "group", SubjectName: "Викладачі кафедри", SubjectEmail: "", Role: "catalog_reader", ExpiresAt: "2027-06-30T15:00:00Z", AttachedEvents: 0 },
]
const GROUPS = ["Викладачі кафедри", "Команда змагань", "Асистенти"]

export function ModuleAccessDialog({ canSeeGroups, onClose }: {
  /** Only somebody who may already see the groups is offered a group. */
  canSeeGroups: boolean
  onClose: () => void
}) {
  const t = useT()
  const [grants, setGrants] = useState(SAMPLE)
  const [kind, setKind] = useState<"user" | "group">("user")
  const [who, setWho] = useState("")
  const [role, setRole] = useState<Role>("module_uses")
  const [until, setUntil] = useState("")
  const [removing, setRemoving] = useState<Grant | null>(null)

  const roleOptions = ROLES.map((value) => ({ value, label: t(`exercises.grants.role.${value}`), description: t(`exercises.grants.roleHelp.${value}`) }))
  const date = (value: string) => new Date(value).toLocaleDateString(getLocale())

  function add(event: React.FormEvent) {
    event.preventDefault()
    if (!who.trim()) return
    setGrants((list) => [...list, { ID: who, SubjectType: kind, SubjectName: who, SubjectEmail: "", Role: role, ExpiresAt: until ? new Date(until).toISOString() : null, AttachedEvents: 0 }])
    setWho("")
    setUntil("")
  }

  return <>
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-w-xl" aria-describedby={undefined}>
        <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0">
          <DialogTitle>{t("exercises.access.dialogTitle")}</DialogTitle>
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon" className="-my-2 shrink-0" aria-label={t("exercises.grants.close")}><X aria-hidden="true" className="h-4 w-4" /></Button>
          </DialogClose>
        </DialogHeader>

        <form onSubmit={add} className="grid gap-2">
          {canSeeGroups && <Segmented ariaLabel={t("exercises.grants.kind")} className="justify-self-start" value={kind} onChange={(value) => { setKind(value as "user" | "group"); setWho("") }}
            options={[{ value: "user", label: t("exercises.grants.person") }, { value: "group", label: t("exercises.grants.group") }]} />}
          {kind === "user"
            ? <Input type="email" className="h-10" value={who} onChange={(event) => setWho(event.target.value)} aria-label={t("exercises.grants.email")} placeholder={t("exercises.grants.email")} />
            : <SelectMenu ariaLabel={t("exercises.grants.group")} value={who} onChange={setWho} className="h-10 w-full" placeholder={t("exercises.grants.pickGroup")}
                options={GROUPS.map((name) => ({ value: name, label: name }))} />}
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <SelectMenu ariaLabel={t("exercises.grants.roleLabel")} value={role} onChange={(value) => setRole(value as Role)} className="h-10 w-full" options={roleOptions} />
            <DateTimePicker value={until} onChange={setUntil} allowClear aria-label={t("exercises.grants.until")} placeholder={t("exercises.grants.noEnd")} />
            <Button type="submit" className="h-10" disabled={!who.trim()}>{t("exercises.grants.add")}</Button>
          </div>
        </form>

        <ul className="divide-y divide-border border-t border-border">
          {grants.map((grant) => {
            const group = grant.SubjectType === "group"
            const sub = [grant.SubjectEmail, grant.ExpiresAt ? t("exercises.grants.till", { date: date(grant.ExpiresAt) }) : ""].filter(Boolean).join(" · ")
            return <li key={grant.ID} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <div className="min-w-0 flex-1 basis-40">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">{group && <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}<span className="truncate">{grant.SubjectName}</span></p>
                {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
              </div>
              {grant.Role === "module_owner"
                ? <span className="text-sm text-muted-foreground">{t("exercises.grants.author")}</span>
                : <>
                  <SelectMenu ariaLabel={t("exercises.grants.roleOf", { name: grant.SubjectName })} value={grant.Role} className="w-44" options={roleOptions}
                    onChange={(value) => setGrants((list) => list.map((item) => item.ID === grant.ID ? { ...item, Role: value as Role } : item))} />
                  <Button type="button" variant="ghost" size="icon" aria-label={t("exercises.grants.removeOf", { name: grant.SubjectName })} title={t("exercises.grants.remove")} onClick={() => setRemoving(grant)}>
                    <X aria-hidden="true" className="h-4 w-4" />
                  </Button>
                </>}
            </li>
          })}
        </ul>
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={removing !== null} tone="danger" title={t("exercises.grants.removeTitle")} confirmLabel={t("exercises.grants.remove")}
      description={removing && <>{removing.SubjectName}. {removing.AttachedEvents > 0 && t("exercises.grants.stays", { count: removing.AttachedEvents })}</>}
      onCancel={() => setRemoving(null)} onConfirm={() => { setGrants((list) => list.filter((item) => item.ID !== removing?.ID)); setRemoving(null) }} />
  </>
}
