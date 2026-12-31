"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { Controller, useFormState, useWatch, type UseFormReturn } from "react-hook-form"
import { listExerciseTags, type ExerciseTagSuggestion } from "@/api/exercises/catalog"
import { t } from "@/i18n/t"
import { FieldLabel } from "@/components/ui/field-label"
import type { HelpContent } from "@/components/ui/help-content"
import { FieldError } from "@/components/exercises/editor/fieldErrors"
import { NarrativeFields } from "@/components/exercises/NarrativeFields"
import { TagInput } from "@/components/exercises/TagInput"
import { Input } from "@/components/ui/input"
import { Textarea } from "@ui/controls/textarea"
import type { DraftFormValues, IdentityFormValues } from "@/lib/exerciseSchemas"
import { getTestRunLengths } from "@/api/exercises/deploy"
import { MAX_EXPECTED_MINUTES, runLimit } from "@/lib/runLimit"
import { NumberField } from "@ui/controls/number-field"

type FieldKey = "name" | "description" | "tags" | "note"

/** The «?» of a field (A5): what the field is, the limit, the default. */
function helpOf(key: FieldKey): HelpContent {
  return { intro: t(`ed.a.general.${key}.helpIntro`), ...(key === "note" ? {} : { items: [{ term: t("ed.a.general.limit"), text: t(`ed.a.general.${key}.helpLimit`) }] }), default: t(`ed.a.general.${key}.helpDefault`) }
}

/** A read value is named, not a field: a small heading, no «?». */
function GeneralSectionHeading({ field }: { field: FieldKey }) {
  const t = useT()
  return <h3 className="general-read-label">{t(`ed.a.general.${field}.label`)}</h3>
}

/** The author's estimate of the time the module takes; the «?» tells the limit of a run it gives, as it is typed. */
function ExpectedTimeField({ draftForm, disabled }: { draftForm: UseFormReturn<DraftFormValues>; disabled: boolean }) {
  const t = useT()
  const expected = useWatch({ control: draftForm.control, name: "ExpectedMinutes" }) ?? 0
  const [run, setRun] = useState<{ longest: number; factor?: number }>({ longest: 0 })
  useEffect(() => {
    let cancelled = false
    // Without the platform's numbers the limit is still told with the default ones; the server applies the real ones.
    getTestRunLengths().then((lengths) => { if (!cancelled) setRun({ longest: lengths.MaxMinutes ?? 0, factor: lengths.LimitFactor }) }, () => {})
    return () => { cancelled = true }
  }, [])
  const limit = runLimit(expected, run.longest, run.factor)
  return <Controller control={draftForm.control} name="ExpectedMinutes" render={({ field, fieldState }) => <div className="general-field">
    <FieldLabel text={t("ed.a.general.time.label")} htmlFor="exercise-expected-minutes"
      help={{ intro: t("ed.a.general.time.helpIntro"), ...(limit ? { items: [{ term: t("ed.a.general.time.limit"), text: t("ed.a.general.time.minutes", { count: limit }) }] } : {}), default: t("ed.a.general.time.helpDefault") }} />
    <NumberField id="exercise-expected-minutes" ref={field.ref} min={0} max={MAX_EXPECTED_MINUTES} disabled={disabled} value={field.value || ""} onBlur={field.onBlur}
      aria-invalid={Boolean(fieldState.error)} aria-describedby={fieldState.error ? "fe-ExpectedMinutes-error" : undefined} onValue={(value) => field.onChange(Number(value))} />
    <FieldError path="ExpectedMinutes" message={fieldState.error?.message} />
  </div>} />
}

/**
 * The General tab: in read mode the values are plain text under their names and an empty one is not there at all;
 * the forms in edit/new.
 * showNotes: the internal notes are for full access only (admins, the owner event's owners/managers); the API
 * blanks them for everyone else, and the field is left out rather than shown empty.
 */
export function ExerciseGeneralFields({ identityForm, draftForm, disabled, autoFocusName = false, showNotes = true, readOnly = disabled }: {
  identityForm: UseFormReturn<IdentityFormValues>
  draftForm: UseFormReturn<DraftFormValues>
  disabled: boolean
  autoFocusName?: boolean
  showNotes?: boolean
  readOnly?: boolean
}) {
  const t = useT()
  const tags = useWatch({ control: identityForm.control, name: "Tags" })
  const description = useWatch({ control: identityForm.control, name: "Description" })
  const adminNote = useWatch({ control: draftForm.control, name: "AdminNote" })
  // Read mode leaves empty fields out, and the whole part when nothing of it is filled in.
  const nothing = readOnly && !description && !tags.length && !(showNotes && adminNote)
  const { errors } = useFormState({ control: identityForm.control })
  const [pendingTag, setPendingTag] = useState("")
  const [tagSuggestions, setTagSuggestions] = useState<ExerciseTagSuggestion[]>([])

  // The existing tags load on the first focus of the field (most used first), then narrow by what is typed.
  const [tagsTouched, setTagsTouched] = useState(false)
  useEffect(() => {
    if (!tagsTouched) return
    const prefix = pendingTag.trim()
    let cancelled = false
    const timer = window.setTimeout(() => {
      void listExerciseTags(prefix).then((items) => {
        if (!cancelled) setTagSuggestions(items)
      }).catch(() => {
        if (!cancelled) setTagSuggestions([])
      })
    }, 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [pendingTag, tagsTouched])

  const tagError = errors.Tags
  const tagErrorMessage = Array.isArray(tagError)
    ? tagError.find(Boolean)?.message
    : tagError?.message ?? (tagError as { 0?: { message?: string } } | undefined)?.[0]?.message

  return <div className="exercise-general-fields">
    {/* Two parts, by who it is for: the authors' own and what the participant reads. The cover stands beside them (GeneralView). */}
    {!nothing && <section className="general-section" aria-labelledby="general-authors">
    <h2 id="general-authors" className="general-section-title">{t("ed.a.general.section.authors")}</h2>
    {!readOnly && <div className="general-field">
      <FieldLabel text={t("ed.a.general.name.label")} htmlFor="exercise-name" required help={helpOf("name")} />
      <Input disabled={disabled} id="exercise-name" autoFocus={autoFocusName} aria-invalid={Boolean(errors.Name)} aria-describedby={errors.Name ? "fe-Name-error" : undefined} {...identityForm.register("Name", { onChange: () => { if (errors.Name?.type === "server") identityForm.clearErrors("Name") } })} />
      <FieldError path="Name" message={errors.Name?.message} />
    </div>}
    {(!readOnly || description) && <div className="general-field">
      {readOnly ? <GeneralSectionHeading field="description" /> : <FieldLabel text={t("ed.a.general.description.label")} htmlFor="exercise-description" help={helpOf("description")} />}
      {readOnly ? <p className="general-read-value" data-read-field>{description}</p> : <>
        <Textarea disabled={disabled} id="exercise-description" rows={4} className="general-editor" aria-invalid={Boolean(errors.Description)} aria-describedby={errors.Description ? "fe-Description-error" : undefined} {...identityForm.register("Description", { onChange: () => { if (errors.Description?.type === "server") identityForm.clearErrors("Description") } })} />
        <FieldError path="Description" message={errors.Description?.message} />
      </>}
    </div>}
    {(!readOnly || tags.length > 0) && <div className="general-field">
      {readOnly ? <GeneralSectionHeading field="tags" /> : <FieldLabel text={t("ed.a.general.tags.label")} htmlFor="exercise-tags" help={helpOf("tags")} />}
      {readOnly ? <div className="general-read-tags" data-read-field>{tags.map((tag) => <span key={tag} className="general-tag">{tag}</span>)}</div> : <>
        <TagInput disabled={disabled} id="exercise-tags" value={tags} onChange={(nextTags) => identityForm.setValue("Tags", nextTags, { shouldValidate: true })} aria-invalid={Boolean(tagErrorMessage)} aria-describedby={tagErrorMessage ? "fe-Tags-error" : undefined}
          draftValue={pendingTag} serverMatched suggestions={tagSuggestions} onDraftValueChange={setPendingTag}
          createLabel={(tag) => t("ed.a.general.tags.create", { tag })} onFocusChange={(focused) => { if (focused) setTagsTouched(true) }} />
        <FieldError path="Tags" message={tagErrorMessage} />
      </>}
    </div>}
    {!readOnly && <ExpectedTimeField draftForm={draftForm} disabled={disabled} />}
    {showNotes && (!readOnly || adminNote) && <div className="general-field">
      {readOnly ? <GeneralSectionHeading field="note" /> : <FieldLabel text={t("ed.a.general.note.label")} htmlFor="draft-admin-note" help={helpOf("note")} />}
      {readOnly ? <p className="general-read-value" data-read-field>{adminNote}</p> : <Textarea disabled={disabled} id="draft-admin-note" rows={3} className="general-editor general-editor-notes" {...draftForm.register("AdminNote")} />}
    </div>}
    </section>}
    <NarrativeFields draftForm={draftForm} disabled={disabled} readOnly={readOnly} />
  </div>
}
