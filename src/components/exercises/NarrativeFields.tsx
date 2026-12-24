"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState, type ChangeEvent } from "react"
import { Trash2, Upload } from "lucide-react"
import { Controller, useFormState, useWatch, type UseFormReturn } from "react-hook-form"

import { apiGetBlob } from "@/api/client"
import { uploadExerciseFile } from "@/api/exercises/files"
import RichTextEditor from "@/components/editor/RichTextEditor"
import { AttachmentList } from "@/components/exercises/AttachmentList"
import { ModuleCover } from "@/components/exercises/ModuleCover"
import { FieldError, fieldProps, useErrorsAt } from "@/components/exercises/editor/fieldErrors"
import { placeholderMessages, useTextEditor } from "@/components/exercises/editor/tasks/useTextEditor"
import { TaskRichTextView } from "@/components/exercises/TaskRichTextView"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"
import { t } from "@/i18n/t"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { richTextHasContent } from "@/lib/hintText"
import type { ModuleCoverData } from "@/lib/moduleCover"

/** What the server takes as a cover (it looks at the content, not the name), and the size the catalog sends. */
export const COVER = { accept: ["image/png", "image/jpeg", "image/gif", "image/webp"], max: 5 * 1024 * 1024 }

const helpOf = (field: "cover" | "story") => ({
  intro: t(`ed.a.general.${field}.helpIntro`),
  items: [{ term: t("ed.a.general.limit"), text: t(`ed.a.general.${field}.helpLimit`) }],
  default: t(`ed.a.general.${field}.helpDefault`),
})

/** The stored picture as an object URL. Fetched as a file: the inline route does not serve GIF. */
export function CoverPicture({ fileId }: { fileId: string }) {
  const t = useT()
  const [state, setState] = useState<{ id: string; url?: string; failed?: unknown }>({ id: fileId })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    let url = ""
    apiGetBlob(`/api/exercises/files/${encodeURIComponent(fileId)}`).then(
      ({ blob }) => { if (cancelled) return; url = URL.createObjectURL(blob); setState({ id: fileId, url }) },
      (failed) => { if (!cancelled) setState({ id: fileId, failed }) },
    )
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [fileId, attempt])
  const current = state.id === fileId ? state : { id: fileId }
  return <div className="flex aspect-[120/68] w-full max-w-sm items-center justify-center overflow-hidden rounded-md border border-border bg-muted/30">
    {current.url
      // A stored file of the API, not a static asset.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={current.url} alt={t("ed.a.general.cover.alt")} className="h-full w-full object-cover" />
      : current.failed
        ? <LoadError compact message={t("ed.a.general.cover.loadError")} error={current.failed} onRetry={() => { setState({ id: fileId }); setAttempt((n) => n + 1) }} />
        : <Spinner size="md" label={t("admin.loading")} />}
  </div>
}

/** What the participant sees while no picture is uploaded. `hint`: an author may still give the drawing a topic. */
export function DrawnCover({ name, cover, hint = false }: { name: string; cover: ModuleCoverData | null | undefined; hint?: boolean }) {
  const t = useT()
  return <div className="w-full max-w-sm space-y-1" data-testid="auto-cover">
    <ModuleCover cover={cover} title={name} />
    <p className="text-xs text-muted-foreground">{t(hint && cover && !cover.Objects?.length ? "ed.a.general.cover.noTopic" : "ed.a.general.cover.auto")}</p>
  </div>
}

/** The cover of the module: the uploaded picture or the drawn one. Optional, saved with the draft. */
export function CoverSection({ draftForm, disabled, readOnly, name, drawn }: { draftForm: UseFormReturn<DraftFormValues>; disabled: boolean; readOnly: boolean; name: string; drawn?: ModuleCoverData | null }) {
  const t = useT()
  const cover = useWatch({ control: draftForm.control, name: "Narrative.Cover" }) ?? ""
  const { errors } = useFormState({ control: draftForm.control, name: "Narrative" })
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [refused, setRefused] = useState("")
  const [removing, setRemoving] = useState(false)
  const coverError = refused || errors.Narrative?.Cover?.message

  const setCover = (id: string) => { draftForm.setValue("Narrative.Cover", id, { shouldDirty: true }); draftForm.clearErrors("Narrative.Cover") }

  async function picked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setRefused("")
    if (!COVER.accept.includes(file.type)) return setRefused(t("ed.a.general.cover.type"))
    if (file.size > COVER.max) return setRefused(t("ed.a.general.cover.tooBig", { max: COVER.max / 1024 / 1024 }))
    setBusy(0)
    try {
      setCover((await uploadExerciseFile(file, setBusy)).FileID)
    } catch (failure) {
      setRefused(exerciseErrorMessage(failure))
    } finally {
      setBusy(null)
    }
  }

  return <section className="general-section general-cover" aria-label={t("ed.a.general.cover.label")}>
    <FieldLabel as="h2" text={t("ed.a.general.cover.label")} help={helpOf("cover")} labelClassName="general-section-title" />
    {cover ? <CoverPicture fileId={cover} /> : <DrawnCover name={name} cover={drawn} hint={!readOnly} />}
    {!readOnly && <div {...fieldProps("Narrative.Cover", coverError)} tabIndex={-1} className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" className="hidden" data-testid="cover-input" accept={COVER.accept.join(",")} onChange={picked} />
      <Button type="button" variant="outline" size="sm" disabled={disabled} busy={busy !== null} busyLabel={t("admin.exFiles.uploadingProgress", { percent: busy ?? 0 })} onClick={() => input.current?.click()}>
        <Upload aria-hidden="true" className="mr-2 h-4 w-4" />{t(cover ? "ed.a.general.cover.replace" : "ed.a.general.cover.upload")}
      </Button>
      {cover && <Button type="button" variant="ghost" size="sm" disabled={disabled || busy !== null} onClick={() => setRemoving(true)}>
        <Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />{t("ed.a.general.cover.remove")}
      </Button>}
    </div>}
    {!readOnly && <FieldError path="Narrative.Cover" message={coverError} />}
    <ConfirmDialog open={removing} tone="danger" title={t("ed.a.general.cover.removeTitle")} description={t("ed.a.general.cover.removeDescription")}
      confirmLabel={t("ed.a.general.cover.remove")} onCancel={() => setRemoving(false)} onConfirm={() => { setCover(""); setRefused(""); setRemoving(false) }} />
  </section>
}

/** What the participant reads above the tasks: a story and files. Both are optional and saved with the draft. */
export function NarrativeFields({ draftForm, disabled, readOnly }: { draftForm: UseFormReturn<DraftFormValues>; disabled: boolean; readOnly: boolean }) {
  const t = useT()
  const story = useWatch({ control: draftForm.control, name: "Narrative.Story" }) ?? null
  const files = useWatch({ control: draftForm.control, name: "Narrative.Files" }) ?? []
  const { errors } = useFormState({ control: draftForm.control, name: "Narrative" })
  const storyError = errors.Narrative?.Story?.message as string | undefined
  const filesError = errors.Narrative?.Files?.message
  // The story opens every variant; its placeholders are picked from the first one and checked against all at publication.
  const { config, dialog } = useTextEditor(0, "Narrative.Placeholders")
  const placeholderError = placeholderMessages(useErrorsAt("Narrative.Placeholders"), "Narrative.Placeholders").join(" ")

  const hasStory = Boolean(story && richTextHasContent(story))
  // Read mode leaves empty fields out, and the whole part when both are empty.
  if (readOnly && !hasStory && files.length === 0) return null

  return <section className="general-section" aria-labelledby="general-participant">
  <h2 id="general-participant" className="general-section-title">{t("ed.a.general.section.participant")}</h2>
  {(!readOnly || hasStory) && <div className="general-field">
    {readOnly ? <FieldLabel as="h3" text={t("ed.a.general.story.label")} help={helpOf("story")} /> : <FieldLabel as="span" text={t("ed.a.general.story.label")} help={helpOf("story")} />}
    {readOnly
      ? <div className="general-read-box [overflow-wrap:anywhere]" data-read-field>{story && <TaskRichTextView value={story} variables={Object.fromEntries((config.variables ?? []).map((variable) => [variable.name, variable.example ?? variable.name]))} />}</div>
      : <>
        <div {...fieldProps("Narrative.Story", storyError)} tabIndex={-1}>
          <Controller control={draftForm.control} name="Narrative.Story" render={({ field }) => (
            <RichTextEditor {...config} fieldName={field.name} ariaLabel={t("ed.a.general.story.label")} invalid={Boolean(storyError) || Boolean(placeholderError)} value={field.value ?? null} disabled={disabled}
              // An untouched empty editor writes nothing: an empty document is not a story.
              onChange={(value) => { if (!field.value && !richTextHasContent(value)) return; field.onChange(value); if (storyError) draftForm.clearErrors("Narrative.Story") }} />
          )} />
        </div>
        <FieldError path="Narrative.Story" message={storyError} />
        {placeholderError && <div {...fieldProps("Narrative.Placeholders", placeholderError)} tabIndex={-1}><FieldError path="Narrative.Placeholders" message={placeholderError} /></div>}
        {dialog}
      </>}
  </div>}
  {(!readOnly || files.length > 0) && <div className="general-field">
    <div {...fieldProps("Narrative.Files", filesError)} tabIndex={-1}><AttachmentList module disabled={disabled || readOnly} /></div>
    {!readOnly && <FieldError path="Narrative.Files" message={filesError} />}
  </div>}
  </section>
}
