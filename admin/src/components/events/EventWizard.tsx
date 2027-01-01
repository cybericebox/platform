"use client"

import { unglue } from "@ui/i18n/shortWords"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { createEvent, getInfrastructureAvailable, type EventRow } from "@/api/events/catalog"
import { EventSourcePicker } from "@/components/events/EventSourcePicker"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { FieldHelp } from "@/components/ui/field-help"
import { FieldLabel } from "@/components/ui/field-label"
import { FieldValidation } from "@/components/ui/field-validation"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { Wizard, type WizardStep } from "@/components/ui/wizard"
import type { PersonPick } from "@/api/people"
import { PersonField } from "@/components/people/PersonField"
import { eventErrorField, eventErrorMessage, refusedModules } from "@/lib/eventErrors"
import { eventFormSchema, isoToLocal, localToIso, type EventFormValues } from "@/lib/eventSchemas"
import { eventDomain } from "@/lib/origins"
import { useRole } from "@/lib/useRole"

const STEP_FIELDS = {
  event: ["CopyFrom", "Name", "Tag", "InfrastructureAllowed"],
  time: ["AvailableFrom", "ArchiveAt"],
  owner: ["HeadEmail"],
} as const
type Step = keyof typeof STEP_FIELDS
const stepOf = (field: string) => (Object.keys(STEP_FIELDS) as Step[]).find((step) => (STEP_FIELDS[step] as readonly string[]).includes(field))

/** A new event step by step: what it is, when it is open and whose it is. */
export function EventWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (event: { ID: string; InfrastructureAllowed?: boolean }) => void }) {
  const t = useT()
  const { can, me } = useRole()
  const [draft, setDraft] = useState<EventFormValues>({ Name: "", Tag: "", AvailableFrom: "", ArchiveAt: "" })
  const [head, setHead] = useState<PersonPick | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The choice of the person or of the copied event; null: none, the default follows the connected cluster.
  const [infrastructure, setInfrastructure] = useState<boolean | null>(null)
  // "Copy from an event": the schedule, the settings and the organizers of an existing event; name and tag stay new.
  const [source, setSource] = useState<EventRow | null>(null)
  // null = unknown (still loading, no infrastructure.read or the status request failed):
  // nothing is sent and the backend turns it on only when a cluster is connected.
  const [infrastructureAvailable, setInfrastructureAvailable] = useState<boolean | null>(null)
  const canReadInfrastructure = can("infrastructure.read")

  useEffect(() => {
    if (!canReadInfrastructure) return
    let active = true
    const read = () => getInfrastructureAvailable().then((available) => { if (active) setInfrastructureAvailable(available) }).catch(() => {})
    void read()
    // Read again on the way back from adding an agent in another tab.
    window.addEventListener("focus", read)
    return () => { active = false; window.removeEventListener("focus", read) }
  }, [canReadInfrastructure])

  const clear = (...names: string[]) => setFields((current) => ({ ...current, ...Object.fromEntries(names.map((name) => [name, ""])) }))
  const change = (field: keyof EventFormValues, value: string) => { clear(field); setDraft((current) => ({ ...current, [field]: value })) }

  function chooseSource(next: EventRow | null) {
    setSource(next)
    clear("CopyFrom")
    if (!next) return
    // A date that has passed is not copied: the field stays empty.
    const ahead = (iso: string | null) => iso && Date.parse(iso) > Date.now() ? isoToLocal(iso) : ""
    clear("AvailableFrom", "ArchiveAt")
    setDraft((current) => ({ ...current, Name: current.Name || unglue(t("admin.events.create.copyName", { name: next.Name || next.Tag })), AvailableFrom: ahead(next.AvailableFrom), ArchiveAt: ahead(next.ArchiveAt) }))
    if (next.InfrastructureAllowed !== undefined) setInfrastructure(next.InfrastructureAllowed)
  }

  /** The errors of one step, beside their fields. */
  function check(step: Step): boolean {
    const found: Record<string, string> = {}
    const result = eventFormSchema.safeParse(draft)
    if (!result.success) for (const issue of result.error.issues) found[String(issue.path[0])] ??= issue.message
    if (draft.ArchiveAt && Date.parse(localToIso(draft.ArchiveAt)) <= Date.now()) found.ArchiveAt = t("admin.events.create.archiveAtPast")
    if (!head) found.HeadEmail = t("admin.events.head.emailInvalid")
    const own = Object.fromEntries(STEP_FIELDS[step].filter((field) => found[field]).map((field) => [field, found[field]]))
    setFields((current) => ({ ...current, ...own }))
    return Object.keys(own).length === 0
  }

  async function create() {
    if (!head) return
    setBusy(true)
    setError(null)
    try {
      const saved = await createEvent({
        ...("UserID" in head ? { HeadUserID: head.UserID } : { HeadEmail: head.Email }),
        Name: draft.Name,
        Tag: draft.Tag,
        AvailableFrom: localToIso(draft.AvailableFrom),
        ArchiveAt: draft.ArchiveAt ? localToIso(draft.ArchiveAt) : null,
        ...(infrastructureAvailable === null ? {} : { InfrastructureAllowed: infrastructureAvailable && (infrastructure ?? true) }),
        ...(source ? { CopyFromEventID: source.ID } : {}),
      })
      toast.success(t("admin.events.create.created"))
      onCreated(saved)
    } catch (cause) {
      setBusy(false)
      // A copy refused for its tasks is about the event chosen to copy from: the names stand beside it.
      const refused = source ? refusedModules(cause) : []
      const field = refused.length ? "CopyFrom" : eventErrorField(cause)
      const step = field && stepOf(field)
      if (!step) { setError(eventErrorMessage(cause)); return }
      setFields({ [field]: refused.length ? t("admin.events.create.copyModulesRefused", { modules: refused.map((name) => `«${name}»`).join(", ") }) : eventErrorMessage(cause) })
      return step
    }
  }

  const steps: (WizardStep & { key: Step })[] = [
    { key: "event", title: t("admin.events.create.step.event"), check: () => check("event"), content: <div className="grid gap-4">
      <FieldValidation label={t("admin.events.create.copyFrom")} error={fields.CopyFrom}><EventSourcePicker value={source} onChange={chooseSource} help={<FieldHelp text={t("admin.events.create.copyHelp")} />} /></FieldValidation>
      <div className="space-y-1">
        <FieldLabel htmlFor="new-event-name" required help={t("admin.events.field.nameHelp")}>{t("admin.events.field.name")}</FieldLabel>
        <FieldValidation label={t("admin.events.field.name")} error={fields.Name}><Input id="new-event-name" autoFocus aria-required value={draft.Name} onChange={(event) => change("Name", event.target.value)} /></FieldValidation>
      </div>
      <div className="space-y-1">
        <FieldLabel htmlFor="new-event-tag" required help={t("admin.events.field.tagHelp")}>{t("admin.events.field.tag")}</FieldLabel>
        <FieldValidation label={t("admin.events.field.tag")} error={fields.Tag}><div className="flex h-8 pointer-coarse:h-11 min-w-0 items-center overflow-hidden rounded-md border border-border bg-card text-sm text-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40"><span className="shrink-0 pl-3 text-muted-foreground">https://</span><Input id="new-event-tag" aria-required value={draft.Tag} onChange={(event) => change("Tag", event.target.value)} autoComplete="off" spellCheck={false} placeholder={t("admin.events.field.tagPlaceholder")} className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent px-1 font-mono shadow-none focus-visible:border-0 focus-visible:ring-0" />{eventDomain && <span className="shrink-0 pr-3 font-mono text-muted-foreground">.{eventDomain}</span>}</div></FieldValidation>
      </div>
      {canReadInfrastructure && <div className="space-y-1.5">
        <div className="flex items-center gap-2"><Switch id="new-event-infrastructure" checked={infrastructureAvailable === true && (infrastructure ?? true)} onCheckedChange={setInfrastructure} disabled={infrastructureAvailable !== true} />
          <FieldLabel inRow htmlFor="new-event-infrastructure" help={t("admin.events.field.infrastructureHelp")}>{t("admin.events.field.infrastructure")}</FieldLabel></div>
        {fields.InfrastructureAllowed && <p role="alert" className="text-xs text-destructive">{fields.InfrastructureAllowed}</p>}
        {infrastructureAvailable === false && <p className="text-xs text-muted-foreground">{t("admin.events.field.infrastructureUnavailable")}{" "}
          {/* A new tab: what is typed in the wizard stays; on the way back the answer is read again. */}
          {can("infrastructure.write") ? <a href="/laboratory/clusters?add=1" target="_blank" rel="noopener" className="text-primary hover:underline">{t("admin.agents.add")}</a> : t("admin.events.field.infrastructureAskAdmin")}</p>}
      </div>}
    </div> },
    { key: "time", title: t("admin.events.create.step.time"), check: () => check("time"), content: <div className="grid gap-4">
      <div className="space-y-1">
        <FieldLabel required help={t("admin.events.field.availableFromHelp")}>{t("admin.events.field.availableFrom")}</FieldLabel>
        <FieldValidation label={t("admin.events.field.availableFrom")} error={fields.AvailableFrom}><DateTimePicker value={draft.AvailableFrom} onChange={(value) => change("AvailableFrom", value)} aria-label={t("admin.events.field.availableFrom")} /></FieldValidation>
      </div>
      <div className="space-y-1">
        <FieldLabel help={t("admin.events.field.archiveAtHelp")}>{t("admin.events.field.archiveAt")}</FieldLabel>
        <FieldValidation label={t("admin.events.field.archiveAt")} error={fields.ArchiveAt}><DateTimePicker value={draft.ArchiveAt} onChange={(value) => change("ArchiveAt", value)} aria-label={t("admin.events.field.archiveAt")} allowClear /></FieldValidation>
      </div>
    </div> },
    { key: "owner", title: t("admin.events.create.step.owner"), check: () => check("owner"), content: <div className="space-y-1">
      <FieldLabel htmlFor="new-event-head" required help={t("admin.events.head.help")}>{t("admin.events.head.title")}</FieldLabel>
      <FieldValidation label={t("admin.events.head.title")} error={fields.HeadEmail}><PersonField id="new-event-head" invite self={me?.Email ? me : null} aria-required onChange={(person) => { clear("HeadEmail"); setHead(person) }} /></FieldValidation>
    </div> },
  ]
  return <Wizard narrow title={t("admin.events.create.title")} steps={steps} submitLabel={t("admin.events.create.submit")} busy={busy} busyLabel={t("busy.creating")} error={error} dirty={Object.values(draft).some(Boolean) || !!head || !!source || infrastructure !== null} onSubmit={create} onClose={onClose} />
}
