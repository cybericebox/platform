"use client"
import "@/styles/editor-a.css"

import { useWatch } from "react-hook-form"
import { ExerciseGeneralFields } from "../../ExerciseGeneralFields"
import { ExerciseGeneralMetadata } from "../../ExerciseGeneralMetadata"
import { CoverSection } from "../../NarrativeFields"
import { useEditor } from "../kit"

/** "General": the fields take the width, the facts and the cover stand in a column beside them. */
export function GeneralView() {
  const { form, page, disabled, showNotes } = useEditor()
  const name = useWatch({ control: page.identityForm.control, name: "Name" }) ?? ""
  return <div className="editor-general">
    <ExerciseGeneralFields identityForm={page.identityForm} draftForm={form} disabled={disabled} readOnly={page.viewing} autoFocusName={page.autoFocusName} showNotes={showNotes} />
    <div className="general-aside">
      {page.exercise && <ExerciseGeneralMetadata exercise={page.exercise} publishedVersion={page.publishedVersion} publishedAt={page.publishedAt}
        draftForm={form} status={page.status} resources={page.resources} usageEvents={page.usageEvents} />}
      <CoverSection draftForm={form} disabled={disabled} readOnly={page.viewing} name={name} drawn={page.cover} />
    </div>
  </div>
}
