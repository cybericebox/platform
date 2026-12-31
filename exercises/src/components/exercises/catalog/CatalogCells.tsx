"use client"

import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import { useState } from "react"
import { type ExerciseListItem, type Suitability } from "@/api/exercises/catalog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { catalogStatus, difficultyName, type CatalogStatus } from "@/lib/catalogList"
import { formatExerciseDate, formatExerciseTime } from "@/lib/exerciseStatus"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import {moduleDifficultyKey} from "@ui/difficulty/difficulty"
import { SuitabilityMark } from "@ui/suitability/SuitabilityMark"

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

/** The mark of a module (by its published version, by the draft while never published) and why; most carry none. */
export function SuitabilityBadge({ suitability, stateTask, icon = false }: { suitability?: Suitability; stateTask?: string; /** In the table: the flag alone, its tooltip starting with the word. */ icon?: boolean }) {
  const t = useT()
  if (suitability !== "competition" && suitability !== "not_for_events") return null
  const reason = suitability === "competition" ? t("exercises.suitability.why.competition")
    : stateTask ? t("exercises.suitability.why.stateTask", { name: stateTask }) : t("exercises.suitability.why.state")
  if (icon) {
    const tip = suitability === "competition" ? t("exercises.suitability.tip.competition")
      : stateTask ? t("exercises.suitability.tip.stateTask", { name: stateTask }) : t("exercises.suitability.tip.state")
    return <SuitabilityMark iconOnly value={suitability} label={t(`exercises.suitability.${suitability}`)} reason={tip} />
  }
  return <SuitabilityMark wordOnly value={suitability} label={t(`exercises.suitability.${suitability}`)} reason={reason} />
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

const oneDecimal = () => new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Average difficulty: the level it rounds to and the number (one decimal); «—» when the task has none. */
export function DifficultyCell({ average }: { average: number | null }) {
  const t = useT()
  if (average === null) return <span aria-label={t("exercises.difficulty.none")} className="text-muted-foreground">—</span>
  const level = t(moduleDifficultyKey(difficultyName(average)))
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

// The wide recipients, by the name the server gives them.
const OPEN_TO: Record<string, string> = { events: "exercises.sharing.allEvents" }
export const openToMarks = (recipients: string[] | null | undefined, t: (key: string) => string) => (recipients ?? []).flatMap((recipient) => OPEN_TO[recipient] ? [t(OPEN_TO[recipient])] : [])

/** Whom a module is open to widely: one short mark per audience (people and groups are not listed here). */
export function OpenToCell({ marks }: { marks: string[] }) {
  return <span className="flex flex-wrap items-center gap-1">{marks.map((mark) => <Badge key={mark} tone="info">{mark}</Badge>)}</span>
}

/** The number of subtasks of the first variant; «—» without a variant. */
export function SubtaskCountCell({ count, names = [] }: { count: number | null; names?: string[] }) {
  const t = useT()
  if (count === null) return <span aria-label={t("exercises.subtasks.none")} className="text-muted-foreground">—</span>
  // A click, tap, Enter or Space opens the names in a column. The number stands on the edge of the column's title.
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" aria-label={t("exercises.subtasks.show", { count })}
        className="-mx-1 inline-flex h-7 min-w-7 items-center rounded-sm px-1 tabular-nums underline decoration-dotted underline-offset-4 hover:bg-[var(--ib-hover)] focus-visible:outline-2 focus-visible:outline-primary">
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
