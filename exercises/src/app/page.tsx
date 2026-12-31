"use client"
import { useT } from "@/i18n/useT"
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Copy, Upload } from "lucide-react"
import { useCachedState } from "@/lib/pageCache"
import { useRole } from "@/lib/useRole"
import { listExerciseAuthors, listExercisesPage, listExerciseTags, type ExerciseListItem } from "@/api/exercises/catalog"
import { EXPORT_LIMIT } from "@/api/exercises/archive"
import { listEventOptions, type EventOption } from "@/api/events/list"
import { useExerciseAccess } from "@/components/shell/AccessContext"
import { accessFromRbac, canCreateExercise, canDuplicate, ownerOptions, writableEvents } from "@/lib/exerciseRights"
import { catalogQuery } from "@/lib/catalogQuery"
import { DIFFICULTY_LEVELS, difficultyName, mergeCardIntoRow, STATUS_FILTERS } from "@/lib/catalogList"
import { onImportsDone } from "@/lib/importJobs"
import { formatExerciseDate } from "@/lib/exerciseStatus"
import { BrowserDraftRow } from "@/components/exercises/catalog/BrowserDraftRow"
import { useBulkActions } from "@/components/exercises/catalog/BulkActions"
import { AuthorCell, DifficultyCell, StatusCell, OpenToCell, openToMarks, SubtaskCountCell, SuitabilityBadge, UpdatedCell } from "@/components/exercises/catalog/CatalogCells"
import { ImportRows } from "@/components/exercises/catalog/ImportRows"
import { ModuleWizard } from "@/components/exercises/ModuleWizard"
import { useBrainUse } from "@/lib/useBrainUse"
import { DuplicateDialog } from "@/components/exercises/DuplicateDialog"
import { ExportDialog } from "@/components/exercises/ExportDialog"
import { ImportDialog } from "@/components/exercises/ImportDialog"
import { InfrastructureIcon } from "@/components/exercises/OwnershipBadges"
import { StandMark } from "@/components/exercises/catalog/StandMark"
import { useMyLabs } from "@/components/shell/MyLabs"
import { chosen, type FilterDef } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { LoadingArea } from "@/components/ui/spinner"
import {moduleDifficultyKey} from "@ui/difficulty/difficulty"

const IDENTITY = "name"
// Off until the person switches them on.
const HIDDEN = ["difficulty", "tags"]
const OPTIONS_LIMIT = 200
const SUITABILITY = [["competition", "exercises.suitability.competition"], ["not_for_events", "exercises.suitability.not_for_events"]] as const

function Catalog() {
  const t = useT()
  const { can, me } = useRole()
  const { access: loadedAccess } = useExerciseAccess()
  const access = loadedAccess ?? accessFromRbac(can)
  // Somebody with a granted module has modules outside their events: they get every storage too, like an admin.
  const wide = access.IsAdmin || access.HasModuleGrants
  const isAdmin = access.IsAdmin
  const canWrite = canCreateExercise(access)
  const canImport = access.CanImport

  // What the filters are chosen from; a list that did not load says so in its filter.
  const [authors, setAuthors] = useCachedState<{ value: string; label: string }[]>("catalog:authors", [])
  const [tags, setTags] = useCachedState<string[]>("catalog:tags", [])
  const [adminEvents, setAdminEvents] = useCachedState<EventOption[]>("catalog:events", [])
  const [asked, setAsked] = useState(0)
  const [answered, setAnswered] = useState<{ authors?: { cause: unknown } | null; tags?: { cause: unknown } | null }>({})
  useEffect(() => {
    if (!loadedAccess) return
    let active = true
    const answer = (key: "authors" | "tags", failed: { cause: unknown } | null) => { if (active) setAnswered((now) => ({ ...now, [key]: failed })) }
    listExerciseAuthors("", OPTIONS_LIMIT).then((list) => { if (active) setAuthors(list.map(({ ID, Name }) => ({ value: ID, label: Name || t("exercises.filter.author.noName") }))); answer("authors", null) }).catch((cause) => answer("authors", { cause }))
    listExerciseTags("", OPTIONS_LIMIT).then((list) => { if (active) setTags(list.map(({ Tag }) => Tag)); answer("tags", null) }).catch((cause) => answer("tags", { cause }))
    if (isAdmin) listEventOptions().then((events) => { if (active) setAdminEvents(events) }).catch(() => undefined)
    return () => { active = false }
  }, [loadedAccess, isAdmin, setAuthors, setTags, setAdminEvents, t, asked])
  // What a filter shows while its values are not there: a kept list stays usable.
  const stateOf = useCallback((key: "authors" | "tags", count: number) => {
    const failed = answered[key]
    if (count > 0) return undefined
    if (failed) return { failed: { cause: failed.cause, retry: () => { setAnswered((now) => ({ ...now, [key]: undefined })); setAsked((n) => n + 1) } } }
    return failed === undefined ? { loading: true } : undefined
  }, [answered])
  const events = useMemo(() => {
    const own = access.Events.map(({ ID, Name, Tag }) => ({ ID, Name, Tag }))
    return isAdmin ? [...own, ...adminEvents.filter((event) => !own.some((one) => one.ID === event.ID))] : own
  }, [access.Events, adminEvents, isAdmin])

  const { items: labs } = useMyLabs()
  const columns = useMemo<ColumnDef<ExerciseListItem>[]>(() => [
    { key: IDENTITY, label: t("admin.ex.col.name"), sort: "name", width: 360, text: (item) => item.Name, cell: (item) => <span className="flex min-w-0 items-center gap-2 max-sm:flex-wrap max-sm:gap-y-1">
      <Link className="ib-table__name block min-w-0 truncate hover:underline" data-overflow-tip={item.Name} href={`/detail?id=${encodeURIComponent(item.ID)}`}>{item.Name}</Link>
      <StandMark moduleId={item.ID} labs={labs} /><InfrastructureIcon show={item.Infrastructure} /><SuitabilityBadge icon suitability={item.Suitability} stateTask={item.StateTask} />
    </span> },
    // On a phone the status is always the second line.
    { key: "status", label: t("admin.ex.col.status"), sort: "status", width: 140, floor: 140, phone: "sub", cell: (item) => <StatusCell item={item} compact /> },
    // Only the wide audiences, a list: nothing open, an empty cell (and no line of a phone row).
    { key: "openTo", label: t("exercises.open.label"), sort: "openTo", firstDesc: true, width: 160, phone: "sub", text: (item) => openToMarks(item.OpenTo, t).join(", "), cell: (item) => { const marks = openToMarks(item.OpenTo, t); return marks.length ? <OpenToCell marks={marks} /> : null } },
    { key: "subtasks", label: t("admin.ex.col.subtasks"), sort: "subtasks", firstDesc: true, width: 110, floor: 110, short: (item) => item.TaskCount === null || item.TaskCount === undefined ? null : t("ui.table.labelValue", { label: t("admin.ex.col.subtasks"), value: String(item.TaskCount) }), cell: (item) => <SubtaskCountCell count={item.TaskCount} names={item.TaskNames} /> },
    { key: "variants", label: t("admin.ex.col.variants"), sort: "variants", firstDesc: true, width: 110, cell: (item) => item.VariantCount ?? "—" },
    { key: "author", label: t("admin.ex.col.author"), sort: "author", width: 170, cell: (item) => <AuthorCell name={item.AuthorName} /> },
    { key: "updated", label: t("admin.ex.col.updated"), sort: "updated", firstDesc: true, dim: true, width: 140, text: (item) => formatExerciseDate(item.UpdatedAt), cell: (item) => <UpdatedCell iso={item.UpdatedAt} /> },
    { key: "difficulty", label: t("admin.ex.col.difficulty"), sort: "difficulty", firstDesc: true, width: 180, text: (item) => item.AvgDifficulty === null ? "" : t(moduleDifficultyKey(difficultyName(item.AvgDifficulty))), cell: (item) => <DifficultyCell average={item.AvgDifficulty} /> },
    { key: "tags", label: t("admin.ex.col.tags"), sort: "tags", width: 220, cell: (item) => <span data-overflow-tip={item.Tags.join(", ")}>{item.Tags.join(", ") || "—"}</span> },
  ], [t, labs])

  const defs = useMemo<FilterDef[]>(() => {
    const choice = (key: string, label: string, options: { value: string; label: string }[], ops: FilterDef["ops"] = ["in"]): FilterDef => ({ key, label, type: "choice", ops, options })
    const tagOptions = tags.map((tag) => ({ value: tag, label: tag }))
    return [
      choice("status", t("admin.ex.col.status"), STATUS_FILTERS.filter((status) => status !== "archived" || wide).map((value) => ({ value, label: t(`exercises.status.short.${value}`) }))),
      { ...choice("author", t("admin.ex.col.author"), authors), state: stateOf("authors", authors.length), nothing: "person" as const, emptyLabel: t("exercises.filter.author.notFound") },
      // One list takes tags in and out; the excluded ones keep a parameter of their own in the address.
      { ...choice("tag", t("admin.ex.col.tags"), tagOptions, ["in", "all"]), without: "withoutTag", emptyLabel: t("exercises.filter.tags.notFound"), nothing: "tag" as const, state: stateOf("tags", tags.length) },
      { ...choice("withoutTag", t("admin.ex.col.tags"), tagOptions), hidden: true },
      choice("difficulty", t("exercises.filter.difficulty.label"), DIFFICULTY_LEVELS.map((value) => ({ value, label: t(moduleDifficultyKey(value)) }))),
      { key: "infrastructure", label: t("exercises.filter.infra"), type: "boolean", ops: ["is"] },
      choice("openTo", t("exercises.open.label"), [{ value: "events", label: t("exercises.sharing.allEvents") }, { value: "none", label: t("exercises.open.none") }]),
      choice("suitability", t("exercises.filter.suitability.label"), SUITABILITY.map(([value, label]) => ({ value, label: t(label) }))),
      ...(events.length > 0 ? [{ ...choice("event", t("exercises.filter.events.event"), events.map((event) => ({ value: event.ID, label: event.Name || event.Tag || event.ID }))), nothing: "event" as const, emptyLabel: t("exercises.filter.events.notFound") }] : []),
    ]
  }, [t, authors, tags, events, wide, stateOf, labs])

  // A row is selectable for export or a bulk action (archive) the server allows on it.
  const selectable = (item: ExerciseListItem) => (item.Permissions ? item.Permissions.CanExport : access.CanExport) || Boolean(item.Permissions?.CanArchive)
  // The rows read so far: the selection spans pages, and the bulk actions read the rights of each module.
  const seen = useRef(new Map<string, ExerciseListItem>())
  const list = useIndexList<ExerciseListItem>({
    table: "catalog.modules", columns, hidden: HIDDEN, identity: IDENTITY, defs, defaultSort: { key: "updated", dir: "desc" },
    fetch: async (query) => {
      const page = await listExercisesPage(catalogQuery(query, wide))
      for (const item of page.Items) seen.current.set(item.ID, item)
      return page
    },
    rowId: (item) => item.ID, selectable, selectLimit: EXPORT_LIMIT,
  })
  const [chosenRows, setChosenRows] = useState<ExerciseListItem[]>([])
  useEffect(() => { queueMicrotask(() => setChosenRows([...list.selected].flatMap((id) => seen.current.get(id) ?? []))) }, [list.selected])

  const [making, setMaking] = useState(false)
  const brain = useBrainUse()
  const [exporting, setExporting] = useState(false)
  const [copying, setCopying] = useState<ExerciseListItem | null>(null)
  // Set when the import is opened again from its row; "" is a new one.
  const [importing, setImporting] = useState<string | null>(null)
  const shown = useRef(true)
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  const reload = useRef(list.reload)
  useEffect(() => { reload.current = list.reload })
  // An import ended in the background: the list is read again with its rows kept.
  useEffect(() => onImportsDone(() => reload.current()), [])

  const bulk = useBulkActions({
    selected: chosenRows, canExport: access.CanExport, onExport: () => setExporting(true), onClear: () => list.setSelected(new Set()),
    onChanged: (cards) => { for (const card of cards) { const row = seen.current.get(card.ID); if (!row) continue; const next = mergeCardIntoRow(row, card); seen.current.set(card.ID, next); list.patch(card.ID, next) } },
  })
  const selecting = access.CanExport || access.CanCreateCatalog || access.Events.some((event) => event.CanWrite)

  // The one writable event the filter names: where "Create" and "Import" start.
  const named = chosen(list.bag, "event")
  const target = named.length === 1 && writableEvents(access).some((event) => event.ID === named[0]) ? named[0] : null

  return <div className="ib-index">
    <PageHeader title={t("exercises.nav.catalog")} onTitleLine="always" actions={<>
      <PageMenu items={[canImport && { label: t("exercises.catalog.importTip"), icon: Upload, onSelect: () => setImporting("") }]} />
      {canWrite && <Button type="button" onClick={() => setMaking(true)}>{t("exercises.catalog.create")}</Button>}
    </>} />
    {canWrite && <BrowserDraftRow userId={me?.ID ?? null} />}
    {canImport && <ImportRows onDetails={(jobId) => setImporting(jobId || "")} />}
    <IndexTable<ExerciseListItem> bare list={list} columns={columns} identity={IDENTITY} title={t("exercises.nav.catalog")} rowId={(item) => item.ID} rowLabel={(item) => item.Name} defs={defs}
      searchLabel={t("admin.ex.search")} emptyLabel={t("admin.ex.emptyFiltered")} emptyInitialLabel={t(canWrite ? "admin.ex.empty" : "admin.ex.emptyReadonly")} errorLabel={t("admin.ex.loadError")}
      emptyAction={canWrite && <Button type="button" onClick={() => setMaking(true)}>{t("exercises.catalog.create")}</Button>}
      selectable={selectable} bulk={selecting ? bulk.buttons : undefined} actionsLabel={t("exercises.catalog.moreActions")} actionsWidth={56}
      rowActions={(item) => canDuplicate(item, access) && <HoverTooltip text={t("exercises.duplicate.action")}><Button type="button" variant="ghost" size="icon" aria-label={t("exercises.duplicate.actionNamed", { name: item.Name })} onClick={() => setCopying(item)}><Copy aria-hidden="true" className="h-4 w-4" /></Button></HoverTooltip>} />
    {bulk.dialogs}
    {making && <ModuleWizard access={access} eventId={target} userId={me?.ID ?? null} brain={brain === true} canImport={canImport} onImport={() => { setMaking(false); setImporting("") }} onClose={() => setMaking(false)} />}
    {copying && <DuplicateDialog module={copying} onClose={() => setCopying(null)} />}
    {exporting && <ExportDialog exerciseIds={[...list.selected]} hasSources={chosenRows.some((row) => row.Sources)} onClose={() => setExporting(false)} onExported={() => list.setSelected(new Set())} />}
    {importing !== null && <ImportDialog key={importing || "new"} jobId={importing || undefined} isOriginActive={() => shown.current} targets={ownerOptions(access, t("exercises.owner.catalog"))} initialTarget={target}
      onClose={() => setImporting(null)} onImported={list.reload} />}
  </div>
}

/** The catalog: every module the person may see. */
export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Catalog /></Suspense>
}
