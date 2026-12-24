"use client"

import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useRouter } from "next/navigation"
import { MoreHorizontal } from "lucide-react"
import { EventActionDialog, EventActionItems, type Confirming } from "@/components/events/EventLifecycle"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useCallback, useEffect, useState, type FormEvent } from "react"
import { getEvent, getEventSchedule, listEventManagers, setEventInfrastructure, updateEvent, type Event, type EventManager, type EventRow, type EventSchedule } from "@/api/events/catalog"
import { EventParticipantsCard } from "@/components/events/EventParticipantsCard"
import { useEventSiteAddress } from "@/lib/eventSite"
import { formatListDateTime } from "@/lib/locale"
import { isUnsetEventDate } from "@/lib/eventDates"
import { ExternalLink } from "lucide-react"
import { EventAnalyticsTab } from "@/components/events/EventAnalyticsTab"
import { EventHeadCard } from "@/components/events/EventHeadCard"
import { EventManagersCard } from "@/components/events/EventManagersCard"
import { EventSiteLink } from "@/components/events/EventSiteLink"
import { EventStatusBadge } from "@/components/events/EventStatusBadge"
import { PageHeader } from "@/components/ui/page-header"
import { EventReservationButton } from "@/components/resources/EventReservationButton"
import { SaveButton } from "@/components/ui/save-button"
import { useSavedDraft } from "@/lib/useSavedDraft"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { FieldHelp } from "@/components/ui/field-help"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Input } from "@/components/ui/input"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { NotFoundBlock } from "@/components/ErrorPage"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { FieldValidation } from "@/components/ui/field-validation"
import { eventErrorField, eventErrorMessage } from "@/lib/eventErrors"
import { eventFormSchema, isoToLocal, localToIso } from "@/lib/eventSchemas"
import { useRole } from "@/lib/useRole"

function formOf(event: Event) {
  return {
    Name: event.Name,
    Tag: event.Tag,
    AvailableFrom: isoToLocal(event.AvailableFrom),
    ArchiveAt: isoToLocal(event.ArchiveAt),
  }
}
function payloadOf(draft: ReturnType<typeof formOf> | null) {
  return draft ? { Name: draft.Name.trim(), Tag: draft.Tag, AvailableFrom: localToIso(draft.AvailableFrom), ArchiveAt: draft.ArchiveAt ? localToIso(draft.ArchiveAt) : null } : null
}

const dash = (value: number | undefined | null) => value === undefined || value === null ? "—" : String(value)

/** The summary on top of the card: dates, participants, teams, stands and the ways to the event panel and site. */
function EventSummary({ event, schedule }: { event: EventRow; schedule: EventSchedule | null }) {
  const t = useT()
  const panel = useEventSiteAddress(event.Tag, "/manage").address
  const site = useEventSiteAddress(event.Tag, "").address
  const when = (iso: string | null | undefined) => !iso || isUnsetEventDate(iso) ? "—" : formatListDateTime(iso)
  const facts: [string, string][] = [
    [t("admin.events.summary.start"), when(event.StartAt ?? (schedule?.Configured ? schedule.StartAt : null))],
    [t("admin.events.summary.finish"), when(event.FinishAt ?? schedule?.FinishAt)],
    [t("admin.events.summary.participants"), dash(event.ParticipantsCount)],
    [t("admin.events.summary.teams"), dash(event.TeamsCount)],
    [t("admin.events.summary.stands"), event.StandsTotal === undefined || event.StandsTotal === null ? "—" : `${event.StandsReady ?? 0} / ${event.StandsTotal}`],
  ]
  return <Card><CardContent className="space-y-4 pt-5">
    <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
      {facts.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm text-foreground">{value}</dd></div>)}
    </dl>
    <div className="flex flex-wrap gap-3 text-sm font-medium">
      {panel && <a href={panel} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">{t("admin.events.summary.panel")}<ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></a>}
      {site && <a href={site} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">{t("admin.events.summary.site")}<ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></a>}
    </div>
  </CardContent></Card>
}

export function EventAdminDetail({ id, initialTab, initialReserve = false }: { id: string; initialTab?: string | null; initialReserve?: boolean }) {
  const t = useT()
  const { can, me } = useRole()
  const router = useRouter()
  const [action, setAction] = useState<Confirming | null>(null)
  // A just created event opens with the reservation editor (?reserve=1); closing it forgets that.
  const [reserve, setReserve] = useState(initialReserve)
  function forgetReserve() {
    setReserve(false)
    const url = new URL(window.location.href)
    if (!url.searchParams.has("reserve")) return
    url.searchParams.delete("reserve")
    window.history.replaceState(window.history.state, "", url)
  }
  const [tab, setTab] = useState(initialTab === "analytics" ? "analytics" : "overview")

  // The tab lives in the address (?tab=analytics), so the way back from the event site lands on it.
  function changeTab(next: string) {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === "overview") url.searchParams.delete("tab")
    else url.searchParams.set("tab", next)
    window.history.replaceState(window.history.state, "", url)
  }
  const [event, setEvent] = useCachedState<Event | null>(`event:${id}`, null)
  const [managers, setManagers] = useCachedState<EventManager[]>(`event:${id}:managers`, [])
  const { draft, setDraft, dirty: isDirty, accept } = useSavedDraft(event ? formOf(event) : null, payloadOf)
  const [loading, setLoading] = useState(() => !hasCached(`event:${id}`))
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [schedule, setSchedule] = useCachedState<EventSchedule | null>(`event:${id}:schedule`, null)
  const [tagConfirm, setTagConfirm] = useState(false)
  const [managersLoading, setManagersLoading] = useState(() => !hasCached(`event:${id}:managers`))
  const [managersError, setManagersError] = useState<{ cause: unknown } | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [infraTarget, setInfraTarget] = useState<boolean | null>(null)
  const [infraBusy, setInfraBusy] = useState(false)
  const [infraError, setInfraError] = useState("")

  const load = useCallback(async () => {
    try {
      const record = await getEvent(id)
      setEvent(record)
      setLoadError(null)
    } catch (cause) {
      setLoadError({ cause })
    } finally {
      setLoading(false)
    }
  }, [id, setEvent])

  const loadManagers = useCallback(async () => {
    try {
      setManagers(await listEventManagers(id))
      setManagersError(null)
    } catch (cause) {
      setManagersError({ cause })
    } finally {
      setManagersLoading(false)
    }
  }, [id, setManagers])

  useEffect(() => {
    if (!id) return
    let active = true
    getEvent(id)
      .then((record) => {
        if (!active) return
        setEvent(record)
        setLoadError(null)
      })
      .catch((cause) => { if (active) setLoadError({ cause }) })
      .finally(() => { if (active) setLoading(false) })
    getEventSchedule(id).then((value) => { if (active) setSchedule(value) }).catch(() => { /* the summary shows the access date */ })
    listEventManagers(id)
      .then((memberships) => {
        if (!active) return
        setManagers(memberships)
        setManagersError(null)
      })
      .catch((cause) => { if (active) setManagersError({ cause }) })
      .finally(() => { if (active) setManagersLoading(false) })
    return () => { active = false }
  }, [id, setEvent, setManagers, setSchedule])

  function retryEvent() {
    setLoading(true)
    setLoadError(null)
    void load()
  }

  function retryManagers() {
    setManagersLoading(true)
    void loadManagers()
  }

  // The raw attempts journal is for the event's assigned write moderators only (owner or manager).
  const canOpenJournal = Boolean(me?.ID && managers.some((manager) => manager.UserID === me.ID && (manager.Role === 0 || manager.Role === 1)))
  const writable = can("events.write") && event?.Status !== "archived"

  // Changing the tag changes the address of the event site: ask first.
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (event && draft && draft.Tag !== event.Tag && isDirty && writable && !saving) { setTagConfirm(true); return }
    void doSave()
  }

  async function doSave() {
    if (!event || !draft || !writable || !isDirty || saving) return
    const result = eventFormSchema.safeParse(draft)
    if (!result.success) {
      setFields(Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message])))
      return
    }
    setFields({})
    setSaving(true)
    const submitted = payloadOf(draft)!
    try {
      const next = await updateEvent(event.ID, submitted)
      setEvent({ ...next, Head: next.Head ?? event.Head })
      accept(formOf(next), submitted)
      toast.success(t("admin.events.details.saved"))
    } catch (error) {
      const field = eventErrorField(error)
      if (field) setFields({ [field]: eventErrorMessage(error) })
      else toast.error(eventErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const published = Boolean(event && event.Status !== "archived" && (event.LifecycleStatus ?? "not_published") !== "not_published")
  const infraEditable = writable && !published
  const infraLockReason = !can("events.write") ? t("admin.events.infra.noRights") : event?.Status === "archived" || published ? t("admin.events.infra.locked") : ""

  async function confirmInfrastructure() {
    if (!event || infraTarget === null || infraBusy) return
    setInfraBusy(true)
    setInfraError("")
    try {
      const next = await setEventInfrastructure(event.ID, infraTarget)
      setEvent((current) => current ? { ...current, InfrastructureAllowed: next.InfrastructureAllowed, UpdatedAt: next.UpdatedAt } : next)
      toast.success(t(infraTarget ? "admin.events.infra.savedOn" : "admin.events.infra.savedOff"))
      setInfraTarget(null)
    } catch (error) {
      setInfraError(eventErrorMessage(error))
    } finally {
      setInfraBusy(false)
    }
  }

  if (loading && id) return <LoadingArea className="h-full" label={t("admin.loading")} />
  // A missing event (404) is final: the not-found screen, as for a missing user, not a retry that cannot help.
  const missing = !!loadError && typeof loadError.cause === "object" && loadError.cause !== null && "status" in loadError.cause && loadError.cause.status === 404
  if (missing) return <div className="flex h-full flex-col">
    <PageHeader title={t("admin.nav.events")} crumbs={[{ label: t("admin.nav.events"), href: "/events" }]} />
    <NotFoundBlock title={t("admin.events.notFound")} />
  </div>
  if (!id || loadError || !event || !draft) return <div className="flex h-full flex-col">
    <PageHeader title={t("admin.nav.events")} crumbs={[{ label: t("admin.nav.events"), href: "/events" }]} />
    <LoadError message={t("admin.events.loadError")} error={loadError?.cause} onRetry={id ? retryEvent : undefined} className="flex-1" />
  </div>

  return <div className="space-y-5">
    <PageHeader title={event.Name || event.Tag} crumbs={[{ label: t("admin.nav.events"), href: "/events" }, { label: event.Name || event.Tag }]}
      sub={<EventSiteLink tag={event.Tag} />} actions={<>
        <EventStatusBadge event={event} size={undefined} />
        {can("events.write") && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label={t("admin.events.action.more", { name: event.Name || event.Tag })}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end"><EventActionItems event={event} onAsk={(kind) => setAction({ kind, event })} /></DropdownMenuContent>
        </DropdownMenu>}
      </>} />

    <EventActionDialog confirming={action} onClose={() => setAction(null)} onDone={(kind) => {
      setAction(null)
      if (kind === "delete") router.push("/events")
      else { void load(); getEventSchedule(id).then(setSchedule).catch(() => { /* the summary shows the access date */ }) }
    }} />

    <EventSummary event={event as EventRow} schedule={schedule} />

    <Tabs value={tab} onValueChange={changeTab}>
    <TabsList aria-label={t("admin.events.tabs.label")}>
      <TabsTrigger value="overview">{t("admin.events.tabs.overview")}</TabsTrigger>
      <TabsTrigger value="analytics">{t("admin.events.tabs.analytics")}</TabsTrigger>
    </TabsList>
    <TabsContent value="overview" className="mt-5 space-y-5">
    <Card><CardContent className="pt-5">
      <div className="mb-4"><h2 className="text-base font-semibold text-foreground">{t("admin.events.details.title")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("admin.events.details.description")}</p></div>
      <form className="space-y-4" onSubmit={save}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="event-name" className="text-sm font-medium">{t("admin.events.field.name")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.nameHelp")} /></div><FieldValidation label={t("admin.events.field.name")} error={fields.Name}><Input id="event-name" value={draft.Name} onChange={(e) => { setFields((current) => ({ ...current, Name: "" })); setDraft({ ...draft, Name: e.target.value }) }} required disabled={!writable} /></FieldValidation></div>
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label htmlFor="event-tag" className="text-sm font-medium">{t("admin.events.field.tag")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.tagHelp")} /></div><FieldValidation label={t("admin.events.field.tag")} error={fields.Tag}><Input id="event-tag" value={draft.Tag} onChange={(e) => { setFields((current) => ({ ...current, Tag: "" })); setDraft({ ...draft, Tag: e.target.value }) }} required disabled={!writable} /></FieldValidation></div>
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label className="text-sm font-medium">{t("admin.events.field.availableFrom")} <span className="text-destructive" aria-hidden="true">*</span></label><FieldHelp text={t("admin.events.field.availableFromHelp")} /></div><FieldValidation label={t("admin.events.field.availableFrom")} error={fields.AvailableFrom}><DateTimePicker value={draft.AvailableFrom} onChange={(value) => { setFields((current) => ({ ...current, AvailableFrom: "" })); setDraft({ ...draft, AvailableFrom: value }) }} aria-label={t("admin.events.field.availableFrom")} disabled={!writable} /></FieldValidation></div>
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><label className="text-sm font-medium">{t("admin.events.field.archiveAt")}</label><FieldHelp text={t("admin.events.field.archiveAtHelp")} /></div><FieldValidation label={t("admin.events.field.archiveAt")} error={fields.ArchiveAt}><DateTimePicker value={draft.ArchiveAt} onChange={(value) => { setFields((current) => ({ ...current, ArchiveAt: "" })); setDraft({ ...draft, ArchiveAt: value }) }} aria-label={t("admin.events.field.archiveAt")} allowClear disabled={!writable} /></FieldValidation></div>
        </div>
        <div className="flex items-center gap-1.5" data-testid="event-infrastructure">
          {infraEditable
            ? <Switch id="event-infrastructure" checked={Boolean(event.InfrastructureAllowed)} onCheckedChange={(next) => { setInfraError(""); setInfraTarget(next) }} />
            : <HoverTooltip text={infraLockReason}><span className="inline-flex"><Switch id="event-infrastructure" checked={Boolean(event.InfrastructureAllowed)} onCheckedChange={() => undefined} disabled /></span></HoverTooltip>}
          <label htmlFor="event-infrastructure" className="cursor-pointer select-none text-sm font-medium">{t("admin.events.field.infrastructure")}</label>
          <FieldHelp text={t("admin.events.field.infrastructureHelp")} />
        </div>
        {event.InfrastructureAllowed && event.Status !== "archived" && <div data-testid="event-reservation"><EventReservationButton eventID={event.ID} name={event.Name} initialOpen={reserve} onClosed={forgetReserve} /></div>}
        {writable && <div className="flex justify-end"><SaveButton type="submit" dirty={isDirty} busy={saving}>{t("admin.events.dialog.submit")}</SaveButton></div>}
      </form>
    </CardContent></Card>

    <EventHeadCard eventID={event.ID} head={event.Head} editable={writable} onChanged={() => { void load(); void loadManagers() }} />

    {managersLoading ? <LoadingArea label={t("admin.loading")} /> : managersError ? <Card><CardContent className="pt-5"><LoadError message={t("admin.events.access.loadError")} error={managersError.cause} onRetry={retryManagers} /></CardContent></Card> : <EventManagersCard
      eventID={event.ID}
      managers={managers}
      editable={writable}
      onChanged={(manager) => setManagers((current) => current.some((item) => item.UserID === manager.UserID) ? current.map((item) => item.UserID === manager.UserID ? manager : item) : [...current, manager])}
      onRemoved={(userID) => setManagers((current) => current.filter((item) => item.UserID !== userID))}
    />}
    <EventParticipantsCard eventID={event.ID} editable={writable} />
    </TabsContent>
    <TabsContent value="analytics" className="mt-5">
      <EventAnalyticsTab eventID={event.ID} tag={event.Tag} canOpenJournal={canOpenJournal} />
    </TabsContent>
    </Tabs>

    <ConfirmDialog open={tagConfirm} onCancel={() => setTagConfirm(false)} busy={saving} busyLabel={t("busy.saving")}
      title={t("admin.events.tagChange.title", { tag: draft?.Tag ?? "" })} description={t("admin.events.tagChange.body")}
      confirmLabel={t("admin.events.tagChange.confirm")} onConfirm={() => { setTagConfirm(false); void doSave() }} />

    <ConfirmDialog
      open={infraTarget !== null}
      onCancel={() => setInfraTarget(null)}
      title={t(infraTarget ? "admin.events.infra.confirmOnTitle" : "admin.events.infra.confirmOffTitle")}
      description={t(infraTarget ? "admin.events.infra.confirmOnDescription" : "admin.events.infra.confirmOffDescription")}
      confirmLabel={t(infraTarget ? "admin.events.infra.confirmOn" : "admin.events.infra.confirmOff")}
      busy={infraBusy} busyLabel={t(infraTarget ? "busy.enabling" : "busy.disabling")}
      error={infraError}
      onConfirm={() => void confirmInfrastructure()}
    />
  </div>
}
