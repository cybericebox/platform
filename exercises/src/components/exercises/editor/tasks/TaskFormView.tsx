"use client"

import { useT } from "@/i18n/useT"
import { useRef, type DragEvent } from "react"
import { Controller, useFormContext, useWatch } from "react-hook-form"
import { Separator } from "./Separator"
import RichTextEditor from "@/components/editor/RichTextEditor"
import { richTextHasContent } from "@/lib/hintText"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import type { Difficulty } from "@/api/exercises/versions"
import { AttachmentList, type AttachmentListHandle } from "../../AttachmentList"
import { HintsEditor } from "../../HintsEditor"
import { FieldLabel } from "@/components/ui/field-label"
import { useEditor } from "../context"
import { FieldError, fieldId, useErrorsAt, useFieldError } from "../fieldErrors"
import { CheckSection } from "./CheckSection"
import { RequiresSection } from "./RequiresSection"
import { ChoiceControl, Field, TextControl } from "./fields"
import { setSharedTaskValue } from "./taskShared"
import { TheoryForm } from "./TheoryForm"
import { placeholderMessages, useTextEditor } from "./useTextEditor"
import {taskDifficultyKey} from "@ui/difficulty/difficulty"

const DIFFICULTIES =["elementary", "easy", "medium", "hard", "expert"] as const

/**
 * The form of the selected subtask, in the order of D2: Name + Difficulty; Description; Files for participants; Check;
 * Opens after; Hints. Sections are separated by one divider line. A file dropped anywhere on the form is added
 * to the task. A linked variant changes the answer values and the files only; the rest comes from its base.
 */
export function TaskFormView({ variantIndex, taskIndex }: { variantIndex: number; taskIndex: number }) {
  const { control } = useFormContext<DraftFormValues>()
  const kind = useWatch({ control, name: `Variants.${variantIndex}.Tasks.${taskIndex}.Kind` })
  return kind === "theory" ? <TheoryForm variantIndex={variantIndex} taskIndex={taskIndex} /> : <PracticeForm variantIndex={variantIndex} taskIndex={taskIndex} />
}

function PracticeForm({ variantIndex, taskIndex }: { variantIndex: number; taskIndex: number }) {
  const t = useT()
  const form = useFormContext<DraftFormValues>()
  const { control, clearErrors } = form
  const { disabled, reading, baseIndex } = useEditor()
  const linked = baseIndex >= 0
  const lock = disabled || linked
  const base = `Variants.${variantIndex}.Tasks.${taskIndex}` as const
  const files = useWatch({ control, name: `${base}.Attachments` }) ?? []
  // A section with nothing in it is left out in read mode; the only task has nothing to open after.
  const requires = useWatch({ control, name: `${base}.Requires` }) ?? []
  const hints = useWatch({ control, name: `${base}.Hints` }) ?? []
  const taskCount = (useWatch({ control, name: `Variants.${variantIndex}.Tasks` }) ?? []).length
  const attachments = useRef<AttachmentListHandle>(null)
  const { config, dialog } = useTextEditor(variantIndex, `${base}.Placeholders`)
  const descriptionPath = `${base}.Description`
  const descriptionError = useFieldError(descriptionPath)
  // A placeholder is a chip in the texts, not a control: its errors (a gateway that is gone, none chosen) are listed under the description.
  const placeholderPath = `${base}.Placeholders`
  const placeholderErrors = placeholderMessages(useErrorsAt(placeholderPath), placeholderPath)
  const placeholderError = placeholderErrors.join(" ")
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files")

  return <div data-testid="task-drop-zone" className="subtask-form" data-reading={reading || undefined}
    onDragOver={(event) => { if (!disabled && hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy" } }}
    onDrop={async (event) => {
      if (disabled || !hasFiles(event)) return
      event.preventDefault()
      for (const file of Array.from(event.dataTransfer.files ?? [])) await attachments.current?.upload(file)
    }}>
    <section className="subtask-fields">
      <div className="subtask-head">
        <Field path={`${base}.Name`} label={t("admin.exTask.name")} required help={{ intro: t("ed.b.name.help"), default: t("ed.b.name.default") }}>
          <TextControl path={`${base}.Name`} ariaLabel={t("admin.exTask.name")} disabled={lock} maxLength={60} onValue={(value) => setSharedTaskValue(form, taskIndex, "Name", value)} />
        </Field>
        <Field path={`${base}.Difficulty`} label={t("admin.exTask.difficulty")} required help={{ intro: t("ed.b.difficulty.help"), items: DIFFICULTIES.map((value) => ({ term: t(taskDifficultyKey(value)), text: t(`admin.ex.difficultyHelp.${value}`) })), default: t("ed.b.difficulty.default") }}>
          <ChoiceControl path={`${base}.Difficulty`} ariaLabel={t("admin.exTask.difficulty")} disabled={lock}
            options={DIFFICULTIES.map((value) => ({ value, label: t(taskDifficultyKey(value)) }))}
            placeholder={t("ed.b.difficulty.none")}
            onChoose={(value) => {
              setSharedTaskValue(form, taskIndex, "Difficulty", value as Difficulty)
              // One value for every variant: the «required» marks go with it.
              form.getValues("Variants").forEach((_, index) => clearErrors(`Variants.${index}.Tasks.${taskIndex}.Difficulty`))
            }} />
        </Field>
      </div>
      <div className="space-y-1.5">
        <FieldLabel as="span" id={`${base}-description-label`} text={t("admin.exTask.description")} required help={{ intro: t("ed.b.description.help"), default: t("ed.b.description.default") }} />
        {/* Lexical is the one controlled exception: JSON state lives in the form field via Controller. */}
        <Controller control={control} name={`${base}.Description`} render={({ field, fieldState }) => (
          <RichTextEditor {...config} fieldName={field.name} invalid={Boolean(fieldState.error) || Boolean(placeholderError)} ariaLabel={t("admin.exTask.description")} minHeightClassName="min-h-24"
            ariaDescribedBy={[descriptionError ? `${fieldId(descriptionPath)}-error` : "", placeholderError ? `${fieldId(placeholderPath)}-error` : ""].filter(Boolean).join(" ") || undefined} value={field.value}
            onChange={(value) => { field.onChange(value); if (fieldState.error && richTextHasContent(value)) clearErrors(`${base}.Description`) }} disabled={lock} />
        )} />
        <FieldError path={descriptionPath} />
        {placeholderError && <FieldError path={placeholderPath} message={placeholderError} />}
      </div>
    </section>
    {(!reading || files.length > 0) && <><Separator /><AttachmentList ref={attachments} variantIndex={variantIndex} taskIndex={taskIndex} disabled={disabled} /></>}
    <Separator />
    <CheckSection variantIndex={variantIndex} taskIndex={taskIndex} />
    {(requires.length > 0 || (!reading && taskCount > 1)) && <><Separator /><RequiresSection variantIndex={variantIndex} taskIndex={taskIndex} disabled={lock} /></>}
    {(!reading || hints.length > 0) && <><Separator /><HintsEditor variantIndex={variantIndex} taskIndex={taskIndex} disabled={disabled} textsOnly={linked} editor={config} /></>}
    {dialog}
  </div>
}
