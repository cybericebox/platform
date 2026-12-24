"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { createEvent, getInfrastructureAvailable, type EventRow } from "@/api/events/catalog"
import { EventSourcePicker } from "@/components/events/EventSourcePicker"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { NoAccess } from "@/components/rbac/NoAccess"
import { Card, CardContent } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { FieldHelp } from "@/components/ui/field-help"
import { Input } from "@/components/ui/input"
import { FieldValidation } from "@/components/ui/field-validation"
import { eventErrorField, eventErrorMessage, refusedModules } from "@/lib/eventErrors"
import { eventFormSchema, isoToLocal, localToIso, type EventFormValues } from "@/lib/eventSchemas"
import { eventDomain } from "@/lib/origins"
import { EMAIL_RE } from "@/lib/emailParse"
import { useRole } from "@/lib/useRole"
import { toast } from "@/components/ui/toast"


export default function NewEventPage() {
  const t = useT()
  const domain = eventDomain
  const { can } = useRole()
  const [draft, setDraft] = useState<EventFormValues>({ Name: "", Tag: "", AvailableFrom: "", ArchiveAt: "" })
  const router = useRouter()
  const [head, setHead] = useState("")
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  // The choice of the person or of the copied event; null: none, the default follows the connected cluster.
  const [infrastructure, setInfrastructure] = useState<boolean | null>(null)
  // "Copy from an event": the schedule, the settings and the organizers of an existing event; name and tag stay new.
  const [source, setSource] = useState<EventRow | null>(null)
  function chooseSource(next: EventRow | null) {
    setSource(next)
    setFields((current) => ({ ...current, CopyFrom: "" }))
    if (!next) return
    // A date that has passed is not copied: the field stays empty.
    const ahead = (iso: string | null) => iso && Date.parse(iso) > Date.now() ? isoToLocal(iso) : ""
    setFields((current) => ({ ...current, AvailableFrom: "", ArchiveAt: "" }))
    setDraft((current) => ({ ...current, Name: current.Name || t("admin.events.create.copyName", { name: next.Name || next.Tag }), AvailableFrom: ahead(next.AvailableFrom), ArchiveAt: ahead(next.ArchiveAt) }))
    if (next.InfrastructureAllowed !== undefined) setInfrastructure(next.InfrastructureAllowed)
  }
  // null = unknown (still loading, no infrastructure.read or the status request failed):
  // nothing is sent and the backend turns it on only when a cluster is connected.
  const [infrastructureAvailable, setInfrastructureAvailable] = useState<boolean | null>(null)
  const canReadInfrastructure = can("infrastructure.read")

  useEffect(() => {
    if (!canReadInfrastructure) return
    let active = true
    getInfrastructureAvailable().then((available) => {
      if (!active) return
      setInfrastructureAvailable(available)
    }).catch(() => {})
    return () => { active = false }
  }, [canReadInfrastructure])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = eventFormSchema.safeParse(draft)
    const headInvalid = !EMAIL_RE.test(head.trim())
    const archivePast = Boolean(draft.ArchiveAt) && Date.parse(localToIso(draft.ArchiveAt)) <= Date.now()
    if (!result.success || headInvalid || archivePast) {
      setFields(Object.fromEntries([...(archivePast ? [["ArchiveAt", t("admin.events.create.archiveAtPast")]] : []),
        ...(result.success ? [] : result.error.issues.map((issue) => [String(issue.path[0]), issue.message])),
        ...(headInvalid ? [["HeadEmail", t("admin.events.head.emailInvalid")]] : [])]))
      return
    }
    setFields({})
    setBusy(true)
    try {
      const saved = await createEvent({
        HeadEmail: head.trim(),
        Name: draft.Name,
        Tag: draft.Tag,
        AvailableFrom: localToIso(draft.AvailableFrom),
        ArchiveAt: draft.ArchiveAt ? localToIso(draft.ArchiveAt) : null,
        ...(infrastructureAvailable === null ? {} : { InfrastructureAllowed: infrastructureAvailable && (infrastructure ?? true) }),
        ...(source ? { CopyFromEventID: source.ID } : {}),
      })
      toast.success(t("admin.events.create.created"))
      // An event with infrastructure needs its resources: the card opens with the reservation editor.
      const reserve = saved.InfrastructureAllowed && can("infrastructure.write") ? "&reserve=1" : ""
      router.push(`/events/detail?id=${encodeURIComponent(saved.ID)}${reserve}`)
    } catch (cause) {
      const field = eventErrorField(cause)
      // A copy refused for its modules is about the event chosen to copy from: the names stand beside it.
      const modules = source ? refusedModules(cause) : []
      if (modules.length) setFields({ CopyFrom: t("admin.events.create.copyModulesRefused", { modules: modules.map((name) => `«${name}»`).join(", ") }) })
      else if (field) setFields({ [field]: eventErrorMessage(cause) })
      else toast.error(eventErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!can("events.write")) return <NoAccess message={t("admin.events.create.forbidden")} />

  return <div className="w-full space-y-5">
    <PageHeader title={t("admin.events.create.title")} help={t("admin.events.create.description")}
      crumbs={[{ label: t("admin.nav.events"), href: "/events" }, { label: t("admin.events.create.title") }]} />
    <Card><CardContent className="pt-5">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <FieldValidation label={t("admin.events.create.copyFrom")} error={fields.CopyFrom}><EventSourcePicker value={source} onChange={chooseSource} help={<FieldHelp text={t("admin.events.create.copyHelp")} />} /></FieldValidation>
        <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="new-event-name" className="text-sm font-medium">{t("admin.events.field.name")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.nameHelp")} /></div><FieldValidation label={t("admin.events.field.name")} error={fields.Name}><Input id="new-event-name" value={draft.Name} onChange={(event) => { setFields((current) => ({ ...current, Name: "" })); setDraft({ ...draft, Name: event.target.value }) }} required /></FieldValidation></div>
        <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="new-event-tag" className="text-sm font-medium">{t("admin.events.field.tag")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.tagHelp")} /></div><FieldValidation label={t("admin.events.field.tag")} error={fields.Tag}><div className="flex h-10 min-w-0 items-center overflow-hidden rounded-md border border-border bg-card text-sm text-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40"><span className="shrink-0 pl-3 text-muted-foreground">https://</span><Input id="new-event-tag" value={draft.Tag} onChange={(event) => { setFields((current) => ({ ...current, Tag: "" })); setDraft({ ...draft, Tag: event.target.value }) }} autoComplete="off" spellCheck={false} placeholder={t("admin.events.field.tagPlaceholder")} required className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent px-1 font-mono shadow-none focus-visible:border-0 focus-visible:ring-0" />{domain && <span className="shrink-0 pr-3 font-mono text-muted-foreground">.{domain}</span>}</div></FieldValidation></div>
        <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="new-event-head" className="text-sm font-medium">{t("admin.events.head.title")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.head.help")} /></div><FieldValidation label={t("admin.events.head.title")} error={fields.HeadEmail}><Input id="new-event-head" type="email" autoComplete="off" value={head} onChange={(event) => { setFields((current) => ({ ...current, HeadEmail: "" })); setHead(event.target.value) }} required /></FieldValidation></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label className="text-sm font-medium">{t("admin.events.field.availableFrom")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.availableFromHelp")} /></div><FieldValidation label={t("admin.events.field.availableFrom")} error={fields.AvailableFrom}><DateTimePicker value={draft.AvailableFrom} onChange={(value) => { setFields((current) => ({ ...current, AvailableFrom: "" })); setDraft({ ...draft, AvailableFrom: value }) }} aria-label={t("admin.events.field.availableFrom")} /></FieldValidation></div>
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label className="text-sm font-medium">{t("admin.events.field.archiveAt")}</label><FieldHelp text={t("admin.events.field.archiveAtHelp")} /></div><FieldValidation label={t("admin.events.field.archiveAt")} error={fields.ArchiveAt}><DateTimePicker value={draft.ArchiveAt} onChange={(value) => { setFields((current) => ({ ...current, ArchiveAt: "" })); setDraft({ ...draft, ArchiveAt: value }) }} aria-label={t("admin.events.field.archiveAt")} allowClear /></FieldValidation></div>
        </div>
        {canReadInfrastructure && <div className="space-y-1.5"><div className="flex items-center gap-1.5"><div className="flex items-center gap-2"><Switch id="new-event-infrastructure" checked={infrastructureAvailable === true && (infrastructure ?? true)} onCheckedChange={setInfrastructure} disabled={infrastructureAvailable !== true} /><label htmlFor="new-event-infrastructure" className="text-sm leading-snug cursor-pointer select-none">{t("admin.events.field.infrastructure")}</label></div><FieldHelp text={t("admin.events.field.infrastructureHelp")} /></div>{fields.InfrastructureAllowed && <p role="alert" className="text-xs text-destructive">{fields.InfrastructureAllowed}</p>}{infrastructureAvailable === false && <p className="text-xs text-muted-foreground">{t("admin.events.field.infrastructureUnavailable")}</p>}</div>}
        <div className="flex justify-end gap-2"><Button asChild type="button" variant="outline"><Link href="/events">{t("admin.events.dialog.cancel")}</Link></Button><Button type="submit" busy={busy} busyLabel={t("busy.creating")} disabled={!draft.Name.trim() || !draft.Tag.trim() || !draft.AvailableFrom || !head.trim()}>{t("admin.events.dialog.submit")}</Button></div>
      </form>
    </CardContent></Card>
  </div>
}
