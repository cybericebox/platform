"use client"
import "@/styles/editor-a.css"

import { useWatch } from "react-hook-form"
import { ExerciseGeneralFields } from "../../ExerciseGeneralFields"
import { ExerciseGeneralMetadata } from "../../ExerciseGeneralMetadata"
import { CoverSection } from "../../NarrativeFields"
import { useEditor } from "../kit"
import { ModuleContents } from "./ModuleContents"
import { LoadError } from "@/components/ui/load-error"
import { ModuleStatistics, ModuleUsage } from "../../statistics/ModuleStatistics"
import { useMediaQuery } from "@/components/shell/useMediaQuery"
import { useModuleStatistics } from "../../statistics/useModuleStatistics"
import { useT } from "@/i18n/useT"

/** "General": the fields take the width, the facts and the cover stand in a column beside them. */
export function GeneralView() {
  const t = useT()
  const { form, page, disabled, showNotes } = useEditor()
  const name = useWatch({ control: page.identityForm.control, name: "Name" }) ?? ""
  // In the view only: while editing the page is for the work.
  const statistics = useModuleStatistics(page.viewing ? page.statisticsFor ?? null : null)
  // The check has long rows: a wide window has room for them under the machines, a narrow one keeps it with the facts.
  const solveInMain = useMediaQuery("(min-width: 1200px)") && page.viewing
  const used = statistics.data && statistics.data.Events > 0 ? statistics.data : null
  return <div className={page.viewing ? `editor-general editor-general--view${used ? " editor-general--used" : ""}` : "editor-general"}>
    <div className="general-main">
      {used && <ModuleStatistics moduleId={page.statisticsFor!} statistics={used} />}
      {page.viewing && Boolean(statistics.failed) && <div className="general-main-wide"><LoadError compact message={t("exercises.stats.loadError")} error={statistics.failed} onRetry={statistics.retry} /></div>}
      <ExerciseGeneralFields identityForm={page.identityForm} draftForm={form} disabled={disabled} readOnly={page.viewing} autoFocusName={page.autoFocusName} showNotes={showNotes} />
      {page.viewing && <ModuleContents tasksShown={Boolean(used)} unused={statistics.data?.Events === 0}>{solveInMain && page.solveCard}</ModuleContents>}
    </div>
    {/* one column, «Доступ» at its top: nothing above it may leave a hole (a narrow screen lifts the card above all) */}
    <div className="general-aside">
      {page.ownerField}
      {page.accessCard}
      {!solveInMain && page.solveCard}
      {used && <ModuleUsage statistics={used} />}
      {page.exercise && <ExerciseGeneralMetadata authorShown={page.authorNamed} exercise={page.exercise} publishedVersion={page.publishedVersion} publishedAt={page.publishedAt}
        draftForm={form} resources={page.resources} usageEvents={used ? [] : page.usageEvents} />}
      <CoverSection draftForm={form} disabled={disabled} readOnly={page.viewing} name={name} drawn={page.cover} />
    </div>
  </div>
}
