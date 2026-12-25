"use client"

import { useT } from "@/i18n/useT"
import { useWatch, type UseFormReturn } from "react-hook-form"
import type { Version, VersionResources } from "@/api/exercises/versions"
import type { Exercise } from "@/api/exercises/catalog"
import { FieldHelp } from "@/components/ui/field-help"
import { Badge } from "@/components/ui/badge"
import { DIFFICULTY_LEVELS, difficultyName } from "@/lib/catalogList"
import { formatCPU, formatMemory } from "@/lib/deviceResources"
import { formatBytes } from "@/lib/formatBytes"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { formatExerciseDate, formatExerciseDateTime } from "@/lib/exerciseStatus"

export type GeneralStatus = "published" | "changed" | "draft" | "archived" | "none"

const STATUS_TONE: Record<GeneralStatus, "ok" | "warn" | "neutral" | "muted"> = { published: "ok", changed: "warn", draft: "neutral", archived: "muted", none: "muted" }

/** The mean level (1..6) of variant 1's subtasks, null without one: every variant has the same levels. Theory has none. */
export function averageDifficulty(tasks: { Difficulty: string; Kind?: string }[]): number | null {
  const levels = tasks.filter((task) => task.Kind !== "theory").map((task) => DIFFICULTY_LEVELS.indexOf(task.Difficulty as (typeof DIFFICULTY_LEVELS)[number]) + 1).filter((level) => level > 0)
  return levels.length ? levels.reduce((sum, level) => sum + level, 0) / levels.length : null
}

/**
 * The task's facts beside the General fields: status, publication, counts, the average difficulty (variant 1),
 * the resources of the largest variant (one solution needs that much), the owner event, author and where it is used.
 */
export function ExerciseGeneralMetadata({ exercise, publishedVersion, publishedAt, draftForm, status, resources, usageEvents = [] }: {
  exercise: Exercise
  publishedAt: string | null
  publishedVersion: Version | null
  draftForm: UseFormReturn<DraftFormValues>
  status: GeneralStatus
  resources: VersionResources | null
  usageEvents?: string[]
}) {
  const t = useT()
  const counts = useWatch({ control: draftForm.control, name: "Variants", compute: (variants: DraftFormValues["Variants"]) => ({
    variants: variants.length,
    subtasks: variants[0]?.Tasks.length ?? 0,
    average: averageDifficulty(variants[0]?.Tasks ?? []),
  }) })
  const owner = exercise.Scope === "event" ? exercise.OwnerEventName || exercise.OwnerEvent?.Name || t("exercises.badge.event") : ""
  const largest = resources?.Max
  const publication = publishedVersion?.ID === exercise.PublishedVersionID && publishedVersion?.ExerciseID === exercise.ID ? publishedVersion : null
  return <aside className="general-facts" aria-label={t("admin.exGeneral.facts")}>
    <dl>
      <div><dt>{t("admin.exGeneral.status")}</dt><dd><Badge tone={STATUS_TONE[status]}>{t(`exercises.status.short.${status}`)}</Badge>{publication?.ExerciseID === exercise.ID && publication.Resources?.ResourceHeavy && <Badge tone="info" data-heavy="">{t("exercises.res.heavy")}</Badge>}{exercise.UpdatedAt && <span className="text-muted-foreground">{t("admin.exGeneral.since", { date: formatExerciseDate(exercise.UpdatedAt) })}</span>}</dd></div>
      {publishedAt && <div><dt>{t("admin.exGeneral.published")}</dt><dd><time dateTime={publishedAt} data-published="">{formatExerciseDateTime(publishedAt)}</time></dd></div>}
      <div><dt>{t("admin.exGeneral.counts")}</dt><dd>{t("admin.exGeneral.countsValue", { subtasks: counts.subtasks, variants: counts.variants })}</dd></div>
      <div><dt className="flex items-center gap-1">{t("admin.exGeneral.difficulty")}<FieldHelp text={t("admin.exGeneral.difficultyHelp")} /></dt>
        <dd>{counts.average === null ? "—" : t(`admin.ex.difficulty.${difficultyName(counts.average)}`)}</dd></div>
      {largest && largest.Devices > 0 && <div><dt className="flex items-center gap-1">{t("admin.exGeneral.resources")}<FieldHelp text={t("admin.exGeneral.resourcesMaxHelp")} /></dt>
        <dd>{t("admin.exGeneral.resourcesValue", { cpu: formatCPU(largest.CPUMillicores), memory: formatMemory(largest.MemoryBytes) })}</dd></div>}
      {exercise.Sources && <div><dt>{t("admin.exGeneral.sources")}</dt><dd>{t("admin.exGeneral.sourcesValue", { count: exercise.Sources.Files, size: formatBytes(Math.max(exercise.Sources.Size, 1024)) })}</dd></div>}
      {owner && <div><dt>{t("admin.exGeneral.owner")}</dt><dd>{owner}</dd></div>}
      <div><dt>{t("admin.exGeneral.authorLabel")}</dt><dd>{exercise.AuthorName || t("exercises.author.unknown")}</dd></div>
      {usageEvents.length > 0 && <div><dt>{t("admin.exGeneral.usedIn")}</dt><dd>{usageEvents.join(", ")}</dd></div>}
    </dl>
  </aside>
}
