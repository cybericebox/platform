"use client"
import { useT } from "@/i18n/useT"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { onServiceRestored } from "@/lib/serviceStatus"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useRole } from "@/lib/useRole"
import { listExerciseAuthors, listExercisesPage, type Exercise, type ExerciseListItem } from "@/api/exercises/catalog"
import { listEventOptions, type EventOption } from "@/api/events/list"
import { useExerciseAccess } from "@/components/shell/AccessContext"
import { accessFromRbac, canCreateExercise, canDuplicate, ownerOptions, writableEvents } from "@/lib/exerciseRights"
import {
  clearedFilters, countActiveFilters, defaultFilters, filtersFromSearch, filtersToSearch, hasActiveFilters, loadCatalogPage, MAX_AUTHORS, mergeCardIntoRow, type CatalogFilters,
} from "@/lib/catalogList"
import { FiltersSheet } from "@/components/exercises/catalog/FiltersSheet"
import { PhoneFilters } from "@/components/exercises/catalog/PhoneFilters"
import { CatalogTable } from "@/components/exercises/catalog/CatalogTable"
import { DuplicateDialog } from "@/components/exercises/DuplicateDialog"
import { CatalogCards } from "@/components/exercises/catalog/CatalogCards"
import { CatalogFooter } from "@/components/exercises/catalog/CatalogFooter"
import { CatalogToolbar } from "@/components/exercises/catalog/CatalogToolbar"
import { BrowserDraftRow } from "@/components/exercises/catalog/BrowserDraftRow"
import { ImportRows } from "@/components/exercises/catalog/ImportRows"
import { useCatalogColumns } from "@/components/exercises/catalog/useCatalogColumns"
import { isDefaultLayout } from "@/lib/catalogColumns"
import { useMediaQuery } from "@/components/shell/useMediaQuery"
import type { ChoiceOption } from "@/components/exercises/catalog/FilterChip"
import "@/styles/catalog.css"
import { BulkActions } from "@/components/exercises/catalog/BulkActions"
import { EXPORT_LIMIT } from "@/api/exercises/archive"
import { ExportDialog } from "@/components/exercises/ExportDialog"
import { ImportDialog } from "@/components/exercises/ImportDialog"
import { onImportsDone } from "@/lib/importJobs"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
/** Filters from the URL (static export: read once on mount, no Suspense needed). */
function initialFilters(isAdmin: boolean): CatalogFilters {
  return typeof window === "undefined" ? defaultFilters(isAdmin) : filtersFromSearch(window.location.search, isAdmin)
}

export default function Page() {
  const t = useT()
  const router = useRouter()
  const originActive = useRef(true)
  useEffect(() => { originActive.current = true; return () => { originActive.current = false } }, [])
  const [sheetOpen, setSheetOpen] = useState(false)
  const catalogColumns = useCatalogColumns()
  const columns = catalogColumns.layout.columns
  const mobile = useMediaQuery("(max-width: 639px)", false)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  // The selected rows by ID (the selection spans pages; the bulk actions read the rights of each).
  const [selected, setSelected] = useState<Map<string, ExerciseListItem>>(() => new Map())
  const [exportOpen, setExportOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  // Set when the dialog is reopened on a background import from the indicator.
  const [importJobId, setImportJobId] = useState<string | undefined>()
  const tableScrollRef = useRef<HTMLDivElement>(null)

  const { can, me } = useRole()
  const { access: loadedAccess } = useExerciseAccess()
  const access = loadedAccess ?? accessFromRbac(can)
  const isAdmin = access.IsAdmin
  // Somebody with a granted module has modules outside their events: they get every storage too, like an admin.
  const wide = access.IsAdmin || access.HasModuleGrants
  const [filters, setFilters] = useState<CatalogFilters>(() => initialFilters(wide))
  const [search, setSearch] = useState(filters.search)
  // The page and its size are not in the address: kept here so "back" from a task returns to them.
  const [page, setPage] = useCachedState(`catalog:page:${filtersToSearch(filters, wide)}`, 1)
  const [pageSize, setPageSize] = useCachedState("catalog:pageSize", 50)
  // A list opened before shows its rows at once and reads them again quietly; another filter or page keeps the
  // previous rows under the loading state until its answer.
  const listKey = `catalog:rows:${JSON.stringify([filters, page, pageSize])}`
  const [{ rows, total }, setList] = useCachedState<{ rows: ExerciseListItem[]; total: number }>(listKey, { rows: [], total: 0 }, true)
  const [loading, setLoading] = useState(() => !hasCached(listKey))
  const [adminEvents, setAdminEvents] = useCachedState<EventOption[]>("catalog:events", [])
  // Names of the authors a shared link chose (the chips name them before the author list is opened).
  const [authorNames, setAuthorNames] = useState<Map<string, string>>(() => new Map())
  const canWrite = canCreateExercise(access)
  // Import: admins into the catalog or any event they manage; moderators into their events.
  const canImport = access.CanImport
  const [copying, setCopying] = useState<ExerciseListItem | null>(null)
  const duplicable = (item: ExerciseListItem) => canDuplicate(item, access)
  const canExport = access.CanExport
  const atLimit = selected.size >= EXPORT_LIMIT
  // A row is exportable per the server (a moderator: their events' tasks); an older API falls back to the RBAC right.
  const exportable = (item: ExerciseListItem) => item.Permissions ? item.Permissions.CanExport : canExport
  // A row is selectable for export or a bulk action (archive, access) the server allows on it.
  const selectable = (item: ExerciseListItem) => exportable(item) || Boolean(item.Permissions?.CanArchive)
  const selecting = canExport || access.CanCreateCatalog || access.Events.some((event) => event.CanWrite)
  const pageRows = rows.filter(selectable)
  const allOnPage = pageRows.length > 0 && pageRows.every((row) => selected.has(row.ID))

  function toggle(item: ExerciseListItem) {
    setSelected((current) => {
      const next = new Map(current)
      if (next.has(item.ID)) next.delete(item.ID)
      else if (next.size < EXPORT_LIMIT) next.set(item.ID, item)
      return next
    })
  }

  function toggleAll() {
    setSelected((current) => {
      const next = new Map(current)
      if (allOnPage) {
        for (const row of pageRows) next.delete(row.ID)
      } else {
        for (const row of pageRows) {
          if (next.size >= EXPORT_LIMIT) break
          next.set(row.ID, row)
        }
      }
      return next
    })
  }

  // A bulk action changed these tasks: their rows update in place, nothing reloads.
  function applyCards(cards: Exercise[]) {
    const byId = new Map(cards.map((card) => [card.ID, card]))
    setList((current) => ({ ...current, rows: current.rows.map((row) => {
      const card = byId.get(row.ID)
      return card ? mergeCardIntoRow(row, card) : row
    }) }))
  }

  // A background import ended (any tab of this page load): the list reloads with its rows kept, so nothing flashes.
  useEffect(() => onImportsDone(() => setReloadKey((key) => key + 1)), [])

  useEffect(() => {
    if (!isAdmin || !loadedAccess) return
    let active = true
    listEventOptions().then((events) => { if (active) setAdminEvents(events) }).catch(() => undefined)
    return () => { active = false }
  }, [isAdmin, loadedAccess, setAdminEvents])

  // The authors a link chose are named once; the filter's own list names the ones picked later.
  const [initialAuthors] = useState(() => filters.authors)
  useEffect(() => {
    if (initialAuthors.length === 0) return
    let active = true
    listExerciseAuthors("", MAX_AUTHORS, initialAuthors.slice(0, MAX_AUTHORS))
      .then((authors) => { if (active) setAuthorNames((before) => new Map([...before, ...authors.map((author) => [author.ID, author.Name || t("exercises.filter.author.noName")] as const)])) })
      .catch(() => undefined)
    return () => { active = false }
  }, [initialAuthors, t])

  const eventOptions: EventOption[] = useMemo(() => isAdmin
    ? [...access.Events.map(({ ID, Name, Tag }) => ({ ID, Name, Tag })), ...adminEvents.filter((event) => !access.Events.some((own) => own.ID === event.ID))]
    : access.Events.map(({ ID, Name, Tag }) => ({ ID, Name, Tag })), [isAdmin, access.Events, adminEvents])
  const eventName = (id: string) => {
    const event = eventOptions.find((option) => option.ID === id)
    return event ? event.Name || event.Tag : undefined
  }
  const writableEventIds = writableEvents(access).map((event) => event.ID)
  // The one writable event the filter names: where “Create” and “Import” start.
  const [onlyEvent] = filters.events
  const filteredEvent = filters.events.length === 1 && writableEventIds.includes(onlyEvent) ? onlyEvent : null

  function createHref(): string {
    return filteredEvent ? `/new?event=${encodeURIComponent(filteredEvent)}` : "/new"
  }

  function update(patch: Partial<CatalogFilters>) {
    setFilters((current) => ({ ...current, ...patch }))
    goToPage(1)
  }

  useEffect(() => {
    const id = setTimeout(() => {
      const next = search.trim()
      if (next !== filters.search) update({ search: next })
    }, 300)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update only sets state
  }, [search, filters.search])

  // Keep the filters in the address bar so a reload or a shared link restores them.
  useEffect(() => {
    const query = filtersToSearch(filters, wide)
    if (window.location.search.replace(/^\?/, "") !== query) {
      window.history.replaceState(window.history.state, "", query ? `?${query}` : window.location.pathname)
    }
  }, [filters, wide])

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) { setLoading(!hasCached(listKey)); setError(null) } })
    loadCatalogPage(listExercisesPage, filters, page, pageSize)
      .then((data) => { if (active) setList({ rows: data.Items, total: data.Total }) })
      .catch((cause) => { if (active) setError({ cause }) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [filters, page, pageSize, reloadKey, listKey, setList])

  // After an outage the list is read again; the page itself stays.
  useEffect(() => onServiceRestored(() => setReloadKey((key) => key + 1)), [])

  function goToPage(next: number) {
    if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0
    setLoading(true)
    setPage(next)
  }

  function sort(field: string) {
    const sortDir = field === filters.sortBy ? filters.sortDir === "asc" ? "desc" : "asc" : field === "updated" ? "desc" : "asc"
    update({ sortBy: field, sortDir })
  }

  const retry = () => { setError(null); setLoading(true); setReloadKey((key) => key + 1) }
  const filtered = hasActiveFilters(filters, wide)
  const activeCount = countActiveFilters(filters, wide)
  const reset = () => update(clearedFilters(filters, wide))
  const authorLabel = (id: string) => authorNames.get(id)
  const onAuthorsLoaded = useCallback((options: ChoiceOption[]) => setAuthorNames((before) => new Map([...before, ...options.map(({ value, label }) => [value, label] as const)])), [])
  const fieldsProps = { filters, isAdmin: wide, eventOptions, authorLabel, onAuthorsLoaded, onChange: update }
  const clearSearch = () => { setSearch(""); update({ search: "" }) }
  const sortProps = { activeField: filters.sortBy, direction: filters.sortDir, onSort: sort }
  const openImport = () => { setImportJobId(undefined); setImportOpen(true) }

  return (
    <div className="catalog-screen">
      <h1 className="sr-only">{t("exercises.nav.catalog")}</h1>
      {selected.size === 0 && <CatalogToolbar filters={filters} isAdmin={wide} search={search} onSearch={setSearch} onClearSearch={clearSearch}
        eventOptions={eventOptions} eventName={eventName} authorLabel={authorLabel} onAuthorsLoaded={onAuthorsLoaded} onChange={update}
        columns={columns} onColumns={catalogColumns.setColumns} columnsDefault={isDefaultLayout(catalogColumns.layout)} onColumnsReset={catalogColumns.reset} canImport={canImport} canWrite={canWrite} onImport={openImport} onCreate={() => router.push(createHref())}
        active={activeCount} onOpenSheet={() => setSheetOpen(true)} sheetOpen={mobile && sheetOpen} mobile={mobile} />}
      <BulkActions selected={[...selected.values()]} canExport={canExport} atLimit={atLimit} onExport={() => setExportOpen(true)}
        onClear={() => setSelected(new Map())} onChanged={applyCards} />
      <FiltersSheet open={mobile && sheetOpen} onOpenChange={setSheetOpen} active={activeCount} total={total} onReset={reset}>
        <PhoneFilters {...fieldsProps} open={mobile && sheetOpen} />
      </FiltersSheet>
      {canWrite && <BrowserDraftRow userId={me?.ID ?? null} />}
      {canImport && <ImportRows onDetails={(jobId) => { setImportJobId(jobId || undefined); setImportOpen(true) }} />}
      {mobile
        ? <CatalogCards rows={rows} sortBy={filters.sortBy} sortDir={filters.sortDir} total={total} page={page} pageSize={pageSize} onPage={goToPage} busy={loading} duplicable={duplicable} onDuplicate={setCopying}
          state={error ? <LoadError message={t("admin.ex.loadError")} error={error.cause} onRetry={retry} />
            : loading && rows.length === 0 ? <LoadingArea label={t("admin.loading")} />
            : rows.length === 0 ? <EmptyFiltered filtered={filtered} canWrite={canWrite} picture="cards" onReset={() => { setSearch(""); update({ ...clearedFilters(filters, wide), search: "" }) }} /> : undefined} />
        : <CatalogTable rows={rows} columns={columns} nameWidth={catalogColumns.layout.nameWidth} onWidth={catalogColumns.setWidth} selected={selected} selecting={selecting} selectable={selectable} atLimit={atLimit} allOnPage={allOnPage} pageSelectable={pageRows.length}
          onToggle={toggle} onToggleAll={toggleAll} duplicable={duplicable} onDuplicate={setCopying} sortProps={sortProps} regionRef={tableScrollRef} busy={loading}
          state={error ? <LoadError message={t("admin.ex.loadError")} error={error.cause} onRetry={retry} />
            : loading && rows.length === 0 ? <LoadingArea label={t("admin.loading")} />
            : rows.length === 0 ? <EmptyFiltered filtered={filtered} canWrite={canWrite} picture="table" onReset={() => { setSearch(""); update({ ...clearedFilters(filters, wide), search: "" }) }} /> : undefined}
          footer={!error && total > 0 && <CatalogFooter page={page} pageSize={pageSize} total={total} shown={rows.length} onPage={goToPage} onPageSize={(size) => { setPageSize(size); goToPage(1) }} />} />}
      {copying && <DuplicateDialog module={copying} onClose={() => setCopying(null)} />}
      {exportOpen && <ExportDialog exerciseIds={[...selected.keys()]} onClose={() => setExportOpen(false)} onExported={() => setSelected(new Map())} />}
      {importOpen && <ImportDialog key={importJobId ?? "new"} jobId={importJobId}
        isOriginActive={() => originActive.current} targets={ownerOptions(access, t("exercises.owner.catalog"))} initialTarget={filteredEvent}
        onClose={() => { setImportOpen(false); setImportJobId(undefined) }} onImported={() => setReloadKey((key) => key + 1)} />}
    </div>
  )
}

/** Nothing to show: the tray and a line; after a filter or search, a way back to every task. */
function EmptyFiltered({ filtered, canWrite, picture, onReset }: { filtered: boolean; canWrite: boolean; picture: "cards" | "table"; onReset: () => void }) {
  const t = useT()
  return <div className="flex flex-col items-center gap-1">
    <EmptyState picture={filtered ? undefined : picture} message={t(filtered ? "admin.ex.emptyFiltered" : canWrite ? "admin.ex.empty" : "admin.ex.emptyReadonly")} className="min-h-0 pb-2" />
    {filtered && <Button type="button" size="sm" variant="outline" onClick={onReset}>{t("exercises.filter.reset")}</Button>}
  </div>
}

/** Phone: the order of the cards (the columns are not there to click). */
