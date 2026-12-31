"use client"

import { useT } from "@/i18n/useT"
import { useWatch, type UseFormReturn } from "react-hook-form"
import type { Version, VersionResources } from "@/api/exercises/versions"
import type { Exercise } from "@/api/exercises/catalog"
import { FieldHelp } from "@/components/ui/field-help"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Clock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { DIFFICULTY_LEVELS, difficultyName } from "@/lib/catalogList"
import { formatCPU, formatMemory } from "@/lib/deviceResources"
import { formatBytes } from "@/lib/formatBytes"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { formatExerciseDateTime } from "@/lib/exerciseStatus"
import {moduleDifficultyKey} from "@ui/difficulty/difficulty"

export type GeneralStatus = "published" | "changed" | "draft" | "archived" | "none"

/** The mean level (1..6) of variant 1's subtasks, null without one: every variant has the same levels. Theory has none. */
export function averageDifficulty(tasks: { Difficulty: string; Kind?: string }[]): number | null {
  const levels = tasks.filter((task) => task.Kind !== "theory").map((task) => DIFFICULTY_LEVELS.indexOf(task.Difficulty as (typeof DIFFICULTY_LEVELS)[number]) + 1).filter((level) => level > 0)
  return levels.length ? levels.reduce((sum, level) => sum + level, 0) / levels.length : null
}

/**
 * The task's facts beside the General fields: publication, counts, the average difficulty (variant 1),
 * the resources of the largest variant (one solution needs that much), the author and where it is used.
 */
export function ExerciseGeneralMetadata({ exercise, publishedVersion, publishedAt, draftForm, resources, usageEvents = [], authorShown = false }: {
  exercise: Exercise
  publishedAt: string | null
  publishedVersion: Version | null
  draftForm: UseFormReturn<DraftFormValues>
  resources: VersionResources | null
  usageEvents?: string[]
  /** The access card above already names the author. */
  authorShown?: boolean
}) {
  const t = useT()
  const counts = useWatch({ control: draftForm.control, name: "Variants", compute: (variants: DraftFormValues["Variants"]) => ({
    variants: variants.length,
    average: averageDifficulty(variants[0]?.Tasks ?? []),
  }) })
  const expected = useWatch({ control: draftForm.control, name: "ExpectedMinutes" }) ?? 0
  const largest = resources?.Max
  const publication = publishedVersion?.ID === exercise.PublishedVersionID && publishedVersion?.ExerciseID === exercise.ID ? publishedVersion : null
  return <aside className="general-facts" aria-label={t("admin.exGeneral.facts")}>
    <dl>
      {publishedAt && <div><dt>{t("admin.exGeneral.published")}</dt><dd><time dateTime={publishedAt} data-published="">{formatExerciseDateTime(publishedAt)}</time></dd></div>}
      {/* how many tasks stands beside the list of them; here only that there is more than one variant */}
      {counts.variants > 1 && <div><dt>{t("admin.exGeneral.variants")}</dt><dd>{counts.variants}</dd></div>}
      <div><dt className="flex items-center gap-1">{t("admin.exGeneral.difficulty")}<FieldHelp text={t("admin.exGeneral.difficultyHelp")} /></dt>
        <dd>{counts.average === null ? "—" : t(moduleDifficultyKey(difficultyName(counts.average)))}</dd></div>
      {expected > 0 && <div><dt>{t("admin.exGeneral.time")}</dt><dd><HoverTooltip text={t("admin.exGeneral.timeTip")} tap describe><span tabIndex={0} className="inline-flex items-center gap-1"><Clock size={14} aria-hidden />{t("admin.exGeneral.timeValue", { count: expected })}</span></HoverTooltip></dd></div>}
      {(Boolean(largest?.Devices) || publication?.Resources?.ResourceHeavy) && <div><dt className="flex items-center gap-1">{t("admin.exGeneral.resources")}<FieldHelp text={t("admin.exGeneral.resourcesMaxHelp")} /></dt>
        <dd>{Boolean(largest?.Devices) && t("admin.exGeneral.resourcesValue", { cpu: formatCPU(largest!.CPUMillicores), memory: formatMemory(largest!.MemoryBytes) })}{publication?.Resources?.ResourceHeavy && <Badge tone="info" data-heavy="">{t("exercises.res.heavy")}</Badge>}</dd></div>}
      {exercise.Sources && <div><dt>{t("admin.exGeneral.sources")}</dt><dd>{t("admin.exGeneral.sourcesValue", { count: exercise.Sources.Files, size: formatBytes(Math.max(exercise.Sources.Size, 1024)) })}</dd></div>}
      {!authorShown && <div><dt>{t("admin.exGeneral.authorLabel")}</dt><dd>{exercise.AuthorName || t("exercises.author.unknown")}</dd></div>}
      {usageEvents.length > 0 && <div><dt>{t("admin.exGeneral.usedIn")}</dt><dd>{usageEvents.join(", ")}</dd></div>}
    </dl>
  </aside>
}
