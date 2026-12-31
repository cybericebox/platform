"use client"
import { useT } from "@/i18n/useT"
import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { LayoutDashboard, MoreHorizontal, Plus } from "lucide-react"
import { tPlural } from "@/i18n/plural"
import { errorOr } from "@/i18n/apiError"
import { useRole } from "@/lib/useRole"
import {
  bulkArchiveEvents, getEventFacets, listEventOrganizers, listEventsIndex, type EventOrganizer, type EventRow,
} from "@/api/events/catalog"
import { EventActionDialog, EventActionItems, type Confirming } from "@/components/events/EventLifecycle"
import { EventWizard } from "@/components/events/EventWizard"
import { displayStatus, EventStatusBadge, type DisplayStatus } from "@/components/events/EventStatusBadge"
import { FieldHelp } from "@/components/ui/field-help"
import { EventSiteLink } from "@/components/events/EventSiteLink"
import { EventWhen, whenText } from "@/components/events/EventWhen"
import { useEventSiteAddress } from "@/lib/eventSite"
import { IndexTable, TimeText } from "@ui/table/IndexTable"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import type { FacetSource } from "@ui/table/FilterBar"
import type { FilterDef } from "@ui/table/filters"
import { formatListDateTime, formatNumber } from "@/lib/locale"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadingArea } from "@/components/ui/spinner"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"

const STATUS_FILTERS: DisplayStatus[] = ["not_available", "not_published", "published", "started", "finished", "withdrawn", "archived"]
const IDENTITY = "name"
const BULK_LIMIT = 200
// Off until chosen in «Columns»: with these off the default set fits a 1440 screen beside the menu.
const HIDDEN = ["tag", "owner", "availableFrom"]

const eventName = (event: EventRow) => event.Name || event.Tag
const standsText = (event: EventRow) => event.InfrastructureAllowed === false || event.StandsTotal === undefined || event.StandsTotal === null ? "—" : `${formatNumber(event.StandsReady ?? 0)} / ${formatNumber(event.StandsTotal)}`
/** The owner of the event as told in the list: the name, the address, or the invitation that waits. */
const ownerText = (event: EventRow) => {
  const head = event.Head
  if (!head) return ""
  return [head.FirstName, head.LastName].filter(Boolean).join(" ") || head.Email || head.InvitedEmail
}
const count = (value: number | undefined | null) => value === undefined || value === null ? "—" : formatNumber(value)

/** Said only when something is wrong with the head of an event that still runs: there is none, or their account is inactive. */
function HeadMark({ event }: { event: EventRow }) {
  const t = useT()
  if (!event.Head || event.Status === "archived") return null
  const mark = !event.Head.Assigned ? "admin.events.head.missing" : event.Head.Inactive ? "admin.events.head.inactiveMark" : null
  if (!mark) return null
  const help = t(`${mark}.help`)
  return <HoverTooltip text={help}>
    <Badge size="sm" tone="warn" tabIndex={0} aria-label={t("admin.common.labelValue", { label: t(mark), value: help })}>{t(mark)}</Badge>
  </HoverTooltip>
}

/** The "Event panel" (event /manage) of a row: visible, not hover-only. */
function PanelLink({ tag }: { tag: string }) {
  const t = useT()
  const { address } = useEventSiteAddress(tag, "/manage")
  if (!address) return null
  return <HoverTooltip text={t("admin.events.action.panel")}>
    <Button asChild type="button" variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
      <a href={address} target="_blank" rel="noopener noreferrer" aria-label={`${t("admin.events.action.panel")}: ${tag}`}><LayoutDashboard aria-hidden="true" className="h-4 w-4" /></a>
    </Button>
  </HoverTooltip>
}

function EventsList() {
  const t = useT()
  const { can } = useRole()
  const writable = can("events.write")
  const router = useRouter()
  // The start page opens the wizard by the address.
  const asked = useSearchParams()?.get("new") === "1"
  const [creating, setCreating] = useState(asked)
  function stopCreating() {
    setCreating(false)
    if (asked) router.replace("/events")
  }
  const [organizers, setOrganizers] = useState<EventOrganizer[]>([])
  useEffect(() => {
    let active = true
    listEventOrganizers().then((items) => { if (active) setOrganizers(items) }).catch(() => { /* the organizer filter just has no options */ })
    return () => { active = false }
  }, [])

  const columns = useMemo<ColumnDef<EventRow>[]>(() => [
    { key: IDENTITY, label: t("admin.events.col.name"), sort: "name", width: 220, grow: 200, text: eventName, cell: (ev) => <span className="flex min-w-0 items-center gap-x-2"><Link className="ib-table__name min-w-0 truncate hover:underline" data-overflow-tip={eventName(ev)} href={`/events/detail?id=${encodeURIComponent(ev.ID)}`}>{eventName(ev)}</Link><HeadMark event={ev} /></span> },
    { key: "tag", label: t("admin.events.col.tag"), sort: "tag", width: 140, text: (ev) => ev.Tag, phone: "sub", cell: (ev) => <EventSiteLink tag={ev.Tag} line /> },
    { key: "status", label: t("admin.events.col.status"), sort: "status", phone: "sub", width: 210, text: (ev) => t(`admin.events.lifecycle.${displayStatus(ev)}`), cell: (ev) => <EventStatusBadge event={ev} /> },
    { key: "when", label: t("admin.events.col.when"), help: <FieldHelp text={t("admin.events.col.whenHelp")} />, sort: "start", firstDesc: true, dim: true, width: 250, phone: "sub", text: (ev) => whenText(t, ev), short: (ev) => ev.StartAt || ev.FinishAt ? whenText(t, ev) : null, cell: (ev) => <EventWhen t={t} StartAt={ev.StartAt} FinishAt={ev.FinishAt} /> },
    { key: "owner", label: t("admin.events.col.owner"), width: 180, grow: 120, drop: 1, text: ownerText, phone: "hide", cell: (ev) => <span className="block truncate" data-overflow-tip={ownerText(ev)}>{ownerText(ev) || "—"}</span> },
    { key: "availableFrom", label: t("admin.events.col.organizerAccess"), help: <FieldHelp text={t("admin.events.col.organizerAccessHelp")} />, sort: "availableFrom", firstDesc: true, dim: true, width: 220, drop: 3, text: (ev) => whenText(t, { StartAt: ev.AvailableFrom, FinishAt: ev.ArchiveAt }), phone: "hide", cell: (ev) => <EventWhen t={t} StartAt={ev.AvailableFrom} FinishAt={ev.ArchiveAt} /> },
    { key: "participants", label: t("admin.events.col.participants"), sort: "participants", firstDesc: true, width: 115, drop: 6, text: (ev) => String(ev.ParticipantsCount ?? ""), short: (ev) => ev.ParticipantsCount === undefined || ev.ParticipantsCount === null ? null : tPlural("admin.events.phone.participants", ev.ParticipantsCount), cell: (ev) => count(ev.ParticipantsCount) },
    { key: "teams", label: t("admin.events.col.teams"), sort: "teams", firstDesc: true, width: 110, drop: 4, text: (ev) => String(ev.TeamsCount ?? ""), phone: "hide", cell: (ev) => count(ev.TeamsCount) },
    { key: "stands", label: t("admin.events.col.stands"), sort: "stands", firstDesc: true, width: 100, drop: 5, text: (ev) => ev.StandsTotal === undefined || ev.StandsTotal === null ? "" : standsText(ev), phone: "hide", cell: (ev) => standsText(ev) },
    { key: "updated", label: t("admin.events.col.updated"), sort: "updated", firstDesc: true, dim: true, width: 125, drop: 2, text: (ev) => formatListDateTime(ev.UpdatedAt), phone: "hide", cell: (ev) => <TimeText iso={ev.UpdatedAt}>{formatListDateTime(ev.UpdatedAt)}</TimeText> },
  ], [t])

  const defs = useMemo<FilterDef[]>(() => [
    { key: "status", label: t("admin.events.col.status"), type: "choice", ops: ["in"], options: STATUS_FILTERS.map((value) => ({ value, label: t(`admin.events.lifecycle.${value}`) })) },
    { key: "period", label: t("admin.events.filterPeriod"), type: "date" },
    { key: "organizer", label: t("admin.events.filterOrganizer"), type: "choice", ops: ["in"], options: organizers.map((o) => ({ value: o.UserID, label: o.Name || o.Email })) },
    { key: "infrastructure", label: t("admin.events.filterInfrastructure"), type: "boolean", ops: ["is"] },
  ], [organizers, t])

  const list = useIndexList<EventRow>({
    table: "admin.events", columns, identity: IDENTITY, hidden: HIDDEN, defs, defaultSort: { key: "updated", dir: "desc" },
    fetch: listEventsIndex, rowId: (ev) => ev.ID, selectable: (ev) => ev.Status !== "archived", selectLimit: BULK_LIMIT,
  })
  const facets: FacetSource = (def, others) => getEventFacets(def.key, list.request.search, others)

  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const [bulkArchive, setBulkArchive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  function closeConfirm() { if (!busy) { setBulkArchive(false); setConfirmError(null) } }

  async function runBulkArchive() {
    setBusy(true)
    setConfirmError(null)
    try {
      const ids = [...list.selected]
      const results = await bulkArchiveEvents(ids)
      const done = results.filter((r) => r.Ok).length
      const skipped = ids.length - done
      if (skipped > 0) toast.error(t("admin.events.bulk.partial", { done, skipped }))
      else toast.success(tPlural("admin.events.bulk.done", done))
      setBulkArchive(false)
      list.setSelected(new Set())
      list.reload()
    } catch (err) {
      setConfirmError(errorOr(err, t("admin.events.bulk.error")))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ib-index">
      {/* An event with infrastructure needs its resources: the card opens with the reservation editor. */}
      {writable && creating && <EventWizard onClose={stopCreating} onCreated={(event) => router.push(`/events/detail?id=${encodeURIComponent(event.ID)}${event.InfrastructureAllowed && can("infrastructure.write") ? "&reserve=1" : ""}`)} />}
      <IndexTable<EventRow>
        list={list} columns={columns} identity={IDENTITY} title={t("admin.nav.events")} rowId={(ev) => ev.ID} rowLabel={eventName}
        defs={defs} facets={facets} searchLabel={t("admin.events.search")}
        emptyLabel={t("admin.events.empty")} emptyInitialLabel={t(writable ? "admin.events.emptyInitial" : "admin.events.emptyInitialReadonly")} errorLabel={t("admin.events.loadError")}
        exportName="events"
        actions={writable ? <Button className="shrink-0" onClick={() => setCreating(true)}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.events.create.button")}</Button> : undefined}
        emptyAction={writable ? <Button type="button" onClick={() => setCreating(true)}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.events.create.button")}</Button> : undefined}
        actionsLabel={t("admin.events.col.actions")} actionsWidth={writable ? 100 : 56}
        selectable={(ev) => ev.Status !== "archived"}
        bulk={writable ? <Button type="button" variant="outline" onClick={() => { setConfirmError(null); setBulkArchive(true) }}>{t("admin.events.bulk.archive")}</Button> : undefined}
        rowActions={(ev) => <span className="flex justify-end gap-1">
          <PanelLink tag={ev.Tag} />
          {writable && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" aria-label={t("admin.events.action.more", { name: eventName(ev) })}>
                  <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <EventActionItems event={ev} onAsk={(kind) => setConfirming({ kind, event: ev })} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>}
      />

      <EventActionDialog confirming={confirming} onClose={() => setConfirming(null)} onDone={() => { setConfirming(null); list.reload() }} />

      <ConfirmDialog open={bulkArchive} onCancel={closeConfirm} tone="danger" busy={busy} busyLabel={t("busy.archiving")} error={confirmError}
        title={tPlural("admin.events.bulk.archive.title", list.selected.size)} description={t("admin.events.bulk.archive.body")}
        confirmLabel={t("admin.events.archive.confirm")} onConfirm={() => void runBulkArchive()} />
    </div>
  )
}

export default function Page() {
  const t = useT()
  return (
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
      <EventsList />
    </Suspense>
  )
}
