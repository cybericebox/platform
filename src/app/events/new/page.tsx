"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { createEvent, getInfrastructureAvailable, listEventManagers, listEventsIndex, type Event, type EventManager, type EventRow } from "@/api/events/catalog"
import { SelectMenu } from "@/components/ui/select-menu"
import { EventManagersCard } from "@/components/events/EventManagersCard"
import { Button } from "@/components/ui/button"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { NoAccess } from "@/components/rbac/NoAccess"
import { Card, CardContent } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { FieldHelp } from "@/components/ui/field-help"
import { Input } from "@/components/ui/input"
import { FieldValidation } from "@/components/ui/field-validation"
import { eventErrorField, eventErrorMessage } from "@/lib/eventErrors"
import { eventFormSchema, isoToLocal, localToIso, type EventFormValues } from "@/lib/eventSchemas"
import { eventDomain } from "@/lib/origins"
import { useRole } from "@/lib/useRole"
import { t } from "@/i18n/t"
import { toast } from "@/components/ui/toast"


export default function NewEventPage() {
  const domain = eventDomain
  const { can } = useRole()
  const [draft, setDraft] = useState<EventFormValues>({ Name: "", Tag: "", AvailableFrom: "", ArchiveAt: "" })
  const [created, setCreated] = useState<Event | null>(null)
  const [managers, setManagers] = useState<EventManager[]>([])
  const [managersError, setManagersError] = useState<{ cause: unknown } | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  // The choice of the person or of the copied event; null: none, the default follows the connected cluster.
  const [infrastructure, setInfrastructure] = useState<boolean | null>(null)
  // "Copy from an event": the schedule, the settings and the organizers of an existing event; name and tag stay new.
  const [sources, setSources] = useState<EventRow[]>([])
  const [copyFrom, setCopyFrom] = useState("")
  useEffect(() => {
    let active = true
    listEventsIndex({ search: "", bag: {}, page: 1, pageSize: 100, sortBy: "updated", sortDir: "desc" })
      .then((page) => { if (active) setSources(page.Items ?? []) })
      .catch(() => { /* copying is optional: the form works without it */ })
    return () => { active = false }
  }, [])
  function chooseSource(id: string) {
    setCopyFrom(id)
    const source = sources.find((item) => item.ID === id)
    if (!source) return
    setDraft((current) => ({ ...current, Name: current.Name || t("admin.events.create.copyName", { name: source.Name || source.Tag }), AvailableFrom: isoToLocal(source.AvailableFrom), ArchiveAt: isoToLocal(source.ArchiveAt) }))
    if (source.InfrastructureAllowed !== undefined) setInfrastructure(source.InfrastructureAllowed)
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

  async function refreshManagers(eventID: string) {
    try {
      setManagers(await listEventManagers(eventID))
      setManagersError(null)
    } catch (cause) {
      setManagersError({ cause })
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = eventFormSchema.safeParse(draft)
    if (!result.success) {
      setFields(Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message])))
      return
    }
    setFields({})
    setBusy(true)
    try {
      const saved = await createEvent({
        Name: draft.Name,
        Tag: draft.Tag,
        AvailableFrom: localToIso(draft.AvailableFrom),
        ArchiveAt: draft.ArchiveAt ? localToIso(draft.ArchiveAt) : null,
        ...(infrastructureAvailable === null ? {} : { InfrastructureAllowed: infrastructureAvailable && (infrastructure ?? true) }),
        ...(copyFrom ? { CopyFromEventID: copyFrom } : {}),
      })
      setCreated(saved)
      toast.success(t("admin.events.create.created"))
      await refreshManagers(saved.ID)
    } catch (cause) {
      const field = eventErrorField(cause)
      if (field) setFields({ [field]: eventErrorMessage(cause) })
      else toast.error(eventErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!can("events.write")) return <NoAccess message={t("admin.events.create.forbidden")} />

  return <div className="w-full space-y-5">
    <PageHeader title={t("admin.events.create.title")} sub={t(created ? "admin.events.create.createdNext" : "admin.events.create.description")}
      crumbs={[{ label: t("admin.nav.events"), href: "/events" }, { label: t("admin.events.create.title") }]} />
    {!created ? <Card><CardContent className="pt-5">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        {sources.length > 0 && <div className="space-y-1.5"><div className="flex items-center gap-1.5"><span className="text-sm font-medium">{t("admin.events.create.copyFrom")}</span><FieldHelp text={t("admin.events.create.copyHelp")} /></div>
          <SelectMenu value={copyFrom} onChange={chooseSource} ariaLabel={t("admin.events.create.copyFrom")} placeholder={t("admin.events.create.copyNone")}
            options={[{ value: "", label: t("admin.events.create.copyNone") }, ...sources.map((item) => ({ value: item.ID, label: item.Name || item.Tag }))]} className="w-full" /></div>}
        <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="new-event-name" className="text-sm font-medium">{t("admin.events.field.name")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.nameHelp")} /></div><FieldValidation label={t("admin.events.field.name")} error={fields.Name}><Input id="new-event-name" value={draft.Name} onChange={(event) => { setFields((current) => ({ ...current, Name: "" })); setDraft({ ...draft, Name: event.target.value }) }} required /></FieldValidation></div>
        <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="new-event-tag" className="text-sm font-medium">{t("admin.events.field.tag")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.tagHelp")} /></div><FieldValidation label={t("admin.events.field.tag")} error={fields.Tag}><div className="flex h-10 min-w-0 items-center overflow-hidden rounded-md border border-border bg-card text-sm text-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40"><span className="shrink-0 pl-3 text-muted-foreground">https://</span><Input id="new-event-tag" value={draft.Tag} onChange={(event) => { setFields((current) => ({ ...current, Tag: "" })); setDraft({ ...draft, Tag: event.target.value }) }} autoComplete="off" spellCheck={false} placeholder={t("admin.events.field.tagPlaceholder")} required className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent px-1 font-mono shadow-none focus-visible:border-0 focus-visible:ring-0" />{domain && <span className="shrink-0 pr-3 font-mono text-muted-foreground">.{domain}</span>}</div></FieldValidation></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label className="text-sm font-medium">{t("admin.events.field.availableFrom")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.availableFromHelp")} /></div><FieldValidation label={t("admin.events.field.availableFrom")} error={fields.AvailableFrom}><DateTimePicker value={draft.AvailableFrom} onChange={(value) => { setFields((current) => ({ ...current, AvailableFrom: "" })); setDraft({ ...draft, AvailableFrom: value }) }} aria-label={t("admin.events.field.availableFrom")} /></FieldValidation></div>
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label className="text-sm font-medium">{t("admin.events.field.archiveAt")}</label><FieldHelp text={t("admin.events.field.archiveAtHelp")} /></div><FieldValidation label={t("admin.events.field.archiveAt")} error={fields.ArchiveAt}><DateTimePicker value={draft.ArchiveAt} onChange={(value) => { setFields((current) => ({ ...current, ArchiveAt: "" })); setDraft({ ...draft, ArchiveAt: value }) }} aria-label={t("admin.events.field.archiveAt")} allowClear /></FieldValidation></div>
        </div>
        {canReadInfrastructure && <div className="space-y-1.5"><div className="flex items-center gap-1.5"><div className="flex items-center gap-2"><Switch id="new-event-infrastructure" checked={infrastructureAvailable === true && (infrastructure ?? true)} onCheckedChange={setInfrastructure} disabled={infrastructureAvailable !== true} /><label htmlFor="new-event-infrastructure" className="text-sm leading-snug cursor-pointer select-none">{t("admin.events.field.infrastructure")}</label></div><FieldHelp text={t("admin.events.field.infrastructureHelp")} /></div>{fields.InfrastructureAllowed && <p role="alert" className="text-xs text-destructive">{fields.InfrastructureAllowed}</p>}{infrastructureAvailable === false && <p className="text-xs text-muted-foreground">{t("admin.events.field.infrastructureUnavailable")}</p>}</div>}
        <div className="flex justify-end gap-2"><Button asChild type="button" variant="outline"><Link href="/events">{t("admin.events.dialog.cancel")}</Link></Button><Button type="submit" busy={busy} busyLabel={t("busy.creating")} disabled={!draft.Name.trim() || !draft.Tag.trim() || !draft.AvailableFrom}>{t("admin.events.dialog.submit")}</Button></div>
      </form>
    </CardContent></Card> : <>
      {managersError ? <Card><CardContent className="pt-5"><LoadError message={t("admin.events.access.loadError")} error={managersError.cause} onRetry={() => void refreshManagers(created.ID)} /></CardContent></Card> : <EventManagersCard eventID={created.ID} managers={managers} editable onChanged={(manager) => setManagers((current) => current.some((item) => item.UserID === manager.UserID) ? current.map((item) => item.UserID === manager.UserID ? manager : item) : [...current, manager])} onRemoved={(userID) => setManagers((current) => current.filter((item) => item.UserID !== userID))} />}
      <div className="flex justify-end"><Button asChild><Link href={`/events/detail?id=${encodeURIComponent(created.ID)}`}>{t("admin.events.create.finish")}</Link></Button></div>
    </>}
  </div>
}
