"use client"

import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { getExercise, type ExerciseListItem, type ExerciseOwnership, type Suitability } from "@/api/exercises/catalog"
import { getEventOption } from "@/api/events/list"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { LoadingArea } from "@/components/ui/spinner"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { accessInfo, catalogStatus, difficultyName, type CatalogStatus } from "@/lib/catalogList"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { formatExerciseDate, formatExerciseTime } from "@/lib/exerciseStatus"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

const STATUS_BADGES: Record<CatalogStatus, { key: string; tone: BadgeTone }[]> = {
  published: [{ key: "admin.ex.status.published", tone: "ok" }],
  changed: [{ key: "admin.ex.status.published", tone: "ok" }, { key: "admin.ex.status.changedBadge", tone: "warn" }],
  draft: [{ key: "admin.ex.status.draftOnly", tone: "neutral" }],
  archived: [{ key: "admin.ex.status.archived", tone: "muted" }],
  none: [{ key: "admin.ex.filterStatusNone", tone: "muted" }],
}

/** Status as badges: published is green, draft changes add a yellow badge next to it. */
export function StatusBadges({ status }: { status: CatalogStatus }) {
  const t = useT()
  return <span data-status={status} className="inline-flex flex-wrap items-center gap-1">
    {STATUS_BADGES[status].map(({ key, tone }) => <Badge key={key} tone={tone} data-badge={tone}>{t(key)}</Badge>)}
  </span>
}

/** Tasks with an approved resource elevation are marked in lists. */
export function ResourceHeavyBadge({ show }: { show: boolean }) {
  const t = useT()
  return show ? <Badge tone="info" data-badge="resource-heavy">{t("exercises.res.heavy")}</Badge> : null
}

/** Whether the published version fits a competition; a mixed one carries no mark. */
export function SuitabilityBadge({ suitability }: { suitability?: Suitability }) {
  const t = useT()
  if (suitability !== "competition" && suitability !== "not_for_events") return null
  return <Badge tone={suitability === "competition" ? "info" : "warn"} data-badge={suitability}>{t(`exercises.suitability.${suitability}`)}</Badge>
}

/** One status per row. */
export function StatusCell({ item, compact = false }: { item: ExerciseListItem; compact?: boolean }) {
  const t = useT()
  if (compact) {
    const status = catalogStatus(item)
    const badge = STATUS_BADGES[status].at(-1)!
    return <span data-status={status}><Badge tone={badge.tone} data-badge={badge.tone}>{t(`exercises.status.short.${status}`)}</Badge></span>
  }
  return <span className="inline-flex flex-wrap items-center gap-1">
    <StatusBadges status={catalogStatus(item)} />
    <ResourceHeavyBadge show={item.ResourceHeavy} />
  </span>
}

/**
 * Who can use the exercise. “Selected events” opens the event list; the list
 * API does not return AccessEventIDs, so the card is fetched on first open.
 */
export function AccessCell({ item, eventName }: { item: ExerciseOwnership & { ID: string }; eventName: (id: string) => string | undefined }) {
  const t = useT()
  const info = accessInfo(item)
  const [ids, setIds] = useState<string[] | null>(info.eventIds.length ? info.eventIds : null)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const listed = Object.fromEntries(item.AccessEvents.map((event) => [event.ID, event.Name]))
  const nameOf = (id: string) => listed[id] || eventName(id) || names[id]

  // Names come with the list (admins); otherwise look them up, the ID stays as fallback.
  function resolve(list: string[]) {
    for (const id of list) {
      if (nameOf(id)) continue
      getEventOption(id).then((event) => setNames((current) => ({ ...current, [id]: event.Name || event.Tag || id }))).catch(() => undefined)
    }
  }

  if (info.kind === "event") {
    return <span className="text-sm">{info.eventName ? t("exercises.accessCol.event", { name: info.eventName }) : t("exercises.badge.event")}</span>
  }
  if (info.kind === "unknown") return <span className="text-muted-foreground">—</span>
  if (info.kind !== "selected") {
    const origin = info.kind === "own" && info.eventIds[0] ? eventName(info.eventIds[0]) : undefined
    const level = t(`exercises.access.level.${info.kind}`)
    return origin
      ? <HoverTooltip text={origin}><span className="whitespace-nowrap text-sm">{level}{" "}<span className="sr-only">{origin}</span></span></HoverTooltip>
      : <span className="whitespace-nowrap text-sm">{level}</span>
  }

  const count = ids?.length

  function fetchIds() {
    getExercise(item.ID).then((card) => { setIds(card.AccessEventIDs); resolve(card.AccessEventIDs) }).catch((cause) => setFailed({ cause }))
  }

  function load() {
    if (ids) { resolve(ids); return }
    if (!failed) fetchIds()
  }

  return (
    <Popover onOpenChange={(open) => { if (open) load() }}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex min-w-0 max-w-full items-center gap-1 rounded text-left text-sm underline decoration-dotted underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          {/* The words give way to a narrow column, the number never does. */}
          <span className="truncate">{t("exercises.access.level.selected")}</span>
          {count ? <>{" "}<span className="shrink-0">{t("exercises.accessCol.count", { count })}</span></> : null}
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64">
        <p className="mb-1 text-xs text-muted-foreground">{t("exercises.accessCol.eventsTitle")}</p>
        {failed ? <LoadError compact message={t("exercises.access.loadError")} error={failed.cause} className="h-40 min-h-0" onRetry={() => { setFailed(null); fetchIds() }} />
          : ids === null ? <LoadingArea compact className="h-40" label={t("admin.loading")} />
          : ids.length === 0 ? <EmptyState compact message={t("exercises.access.noEvents")} className="h-40 min-h-0" />
          : <ul className="h-40 space-y-1 overflow-y-auto">
            {ids.map((id) => <li key={id} className="truncate">{nameOf(id) ?? id}</li>)}
          </ul>}
      </PopoverContent>
    </Popover>
  )
}

const oneDecimal = () => new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Average difficulty: the level it rounds to and the number (one decimal); «—» when the task has none. */
export function DifficultyCell({ average }: { average: number | null }) {
  const t = useT()
  if (average === null) return <span aria-label={t("exercises.difficulty.none")} className="text-muted-foreground">—</span>
  const level = t(`admin.ex.difficulty.${difficultyName(average)}`)
  const value = oneDecimal().format(average)
  return <span aria-label={t("exercises.difficulty.value", { level, value })} className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
    <span aria-hidden="true">{level}</span>
    <span aria-hidden="true" className="tabular-nums text-xs text-muted-foreground">{value}</span>
  </span>
}

/** The author's name; «—» when unknown. */
export function AuthorCell({ name, wrap = false }: { name: string; wrap?: boolean }) {
  const t = useT()
  return name
    ? wrap ? <span className="break-words">{name}</span> : <HoverTooltip text={name} truncated><span className="block truncate">{name}</span></HoverTooltip>
    : <span aria-label={t("exercises.author.unknown")} className="text-muted-foreground">—</span>
}

/** The number of subtasks of the first variant; «—» without a variant. */
export function SubtaskCountCell({ count, names = [] }: { count: number | null; names?: string[] }) {
  const t = useT()
  if (count === null) return <span aria-label={t("exercises.subtasks.none")} className="text-muted-foreground">—</span>
  // A click, tap, Enter or Space opens the names in a column; above the row's link overlay (z-10).
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" aria-label={t("exercises.subtasks.show", { count })}
        className="relative z-10 inline-flex h-7 min-w-7 items-center rounded-sm px-1 tabular-nums underline decoration-dotted underline-offset-4 hover:bg-[var(--ib-hover)] focus-visible:outline-2 focus-visible:outline-primary">
        {count}
      </button>
    </PopoverTrigger>
    <PopoverContent className="w-auto min-w-48 max-w-80" aria-label={t("exercises.subtasks.title")}>
      <p className="mb-1 text-xs text-muted-foreground">{t("exercises.subtasks.title")}</p>
      {names.length === 0
        ? <p className="text-muted-foreground">{t("exercises.subtasks.empty")}</p>
        : <ol className="list-decimal space-y-0.5 pl-5">{names.map((name, index) => <li key={`${index}-${name}`}>{name || t("exercises.subtasks.unnamed")}</li>)}</ol>}
    </PopoverContent>
  </Popover>
}

/** When the task changed, in one short line (“today”, “yesterday”, "Oct 20", with the year when it is another one); the full date and time in a tooltip. */
export function UpdatedCell({ iso, now: fixedNow }: { iso: string; now?: Date }) {
  const t = useT()
  const [renderedAt] = useState(() => new Date())
  const now = fixedNow ?? renderedAt
  if (!iso) return <span aria-label={t("admin.ex.none")}>—</span>
  const date = new Date(iso)
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const ago = Math.round((day(now) - day(date)) / 86_400_000)
  const short = ago === 0 ? t("exercises.date.today") : ago === 1 ? t("exercises.date.yesterday")
    : date.toLocaleDateString(getLocale(), date.getFullYear() === now.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" })
  const full = `${formatExerciseDate(iso)}, ${formatExerciseTime(iso)}`
  return <HoverTooltip text={full}><time dateTime={iso} className="whitespace-nowrap text-muted-foreground">{short}<span className="sr-only">, {full}</span></time></HoverTooltip>
}
