"use client"

import { useId, useRef, useState } from "react"
import { ArrowDown, ArrowUp } from "lucide-react"
import { Controller, useFieldArray, useFormContext, useWatch } from "react-hook-form"
import { t } from "@/i18n/t"
import RichTextEditor from "@/components/editor/RichTextEditor"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FieldLabel } from "@/components/ui/field-label"
import { FileInput } from "@/components/ui/file-input"
import { Spinner } from "@/components/ui/spinner"
import { RemoveAction } from "@/components/exercises/RemoveAction"
import { exerciseInlineURL, uploadExerciseAttachment } from "@/api/exercises/files"
import { MAX_CONTENT_BLOCKS, type ContentType } from "@/api/exercises/model"
import { emptyBlock, parseVideoLink } from "@/lib/editor/content"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { AttachmentList, type AttachmentListHandle } from "../../AttachmentList"
import { useExerciseId } from "../../ExerciseIdContext"
import { useEditor } from "../context"
import { FieldError, fieldProps, useFieldError } from "../fieldErrors"
import { RequiresSection } from "./RequiresSection"
import { Separator } from "./Separator"
import { Field, TextControl } from "./fields"
import { setSharedTaskValue, updateSharedTask } from "./taskShared"

const ADDABLE: ContentType[] = ["text", "image", "video", "embed", "file"]

/** What the server takes as a picture or a film of a theory task (it looks at the content, not the name). */
export const MEDIA = {
  image: { accept: ["image/png", "image/jpeg", "image/webp"], max: 5 * 1024 * 1024 },
  video: { accept: ["video/mp4", "video/webm"], max: 50 * 1024 * 1024 },
} as const

/** “Theory”: a name, the content in blocks and what it opens after. Nothing is answered. A file is a block; the list of
 *  files for participants shows only when an imported task already has some. */
export function TheoryForm({ variantIndex, taskIndex }: { variantIndex: number; taskIndex: number }) {
  const form = useFormContext<DraftFormValues>()
  const { disabled, baseIndex } = useEditor()
  const lock = disabled || baseIndex >= 0
  const base = `Variants.${variantIndex}.Tasks.${taskIndex}` as const
  const attachments = useRef<AttachmentListHandle>(null)
  const files = useWatch({ control: form.control, name: `${base}.Attachments` }) ?? []
  const { fields } = useFieldArray({ control: form.control, name: `${base}.Content`, keyName: "rowKey" })
  const blocks = useWatch({ control: form.control, name: `${base}.Content` }) ?? []
  const listError = useFieldError(`${base}.Content`)
  const taskKey = useWatch({ control: form.control, name: `${base}.Key` })

  // The blocks are the same in every variant: a change writes into all of them.
  const change = (next: (list: DraftFormValues["Variants"][number]["Tasks"][number]["Content"]) => DraftFormValues["Variants"][number]["Tasks"][number]["Content"]) =>
    updateSharedTask(form, taskIndex, (task) => ({ ...task, Content: next(task.Content) }))
  // An upload ends later: the subtask and the block are found again by their keys (either may have moved or be gone).
  const stored = (taskKey: string, blockKey: string, file: { FileID: string; Name: string }) => {
    const index = form.getValues(`Variants.${variantIndex}.Tasks`).findIndex((task) => task.Key === taskKey)
    if (index >= 0) updateSharedTask(form, index, (task) => ({ ...task, Content: task.Content.map((item) => (item.Key === blockKey ? { ...item, FileID: file.FileID, Name: file.Name } : item)) }))
  }
  const move = (from: number, to: number) => change((list) => { const next = [...list]; const [item] = next.splice(from, 1); next.splice(to, 0, item); return next })

  return <div className="subtask-form">
    <section className="subtask-fields">
      <Field path={`${base}.Name`} label={t("ed.b.theory.name")} required help={{ intro: t("ed.b.theory.name.help"), default: t("ed.b.name.default") }}>
        <TextControl path={`${base}.Name`} ariaLabel={t("ed.b.theory.name")} disabled={lock} maxLength={60} onValue={(value) => setSharedTaskValue(form, taskIndex, "Name", value)} />
      </Field>
    </section>
    <Separator />
    <section className="subtask-section space-y-3" aria-labelledby={`${base}-content`}>
      <FieldLabel as="h4" id={`${base}-content`} text={t("ed.b.theory.content")} labelClassName="text-sm" required help={{ intro: t("ed.b.theory.content.help"), default: t("ed.b.theory.content.default") }} />
      <div {...fieldProps(`${base}.Content`, listError)} tabIndex={-1} className="space-y-3 focus-visible:outline-none">
        {fields.map((field, index) => {
          const block = blocks[index]
          if (!block) return null
          const at = `${base}.Content.${index}`
          const label = t(`ed.b.block.${block.Type}`)
          return <div key={block.Key} className="space-y-2 rounded-md border border-border p-3" data-testid="theory-block">
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{index + 1}. {label}</span>
              {!lock && <>
                <Button type="button" variant="ghost" size="icon" aria-label={t("ed.b.block.up", { n: index + 1 })} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp aria-hidden="true" className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={t("ed.b.block.down", { n: index + 1 })} disabled={index === fields.length - 1} onClick={() => move(index, index + 1)}><ArrowDown aria-hidden="true" className="h-4 w-4" /></Button>
                <RemoveAction ariaLabel={t("ed.b.block.remove", { n: index + 1 })} onClick={() => change((list) => list.filter((_, i) => i !== index))} />
              </>}
            </div>
            {block.Type === "text" && <>
              <Controller control={form.control} name={`${base}.Content.${index}.Doc`} render={({ field: doc, fieldState }) => (
                <RichTextEditor fieldName={doc.name} ariaLabel={`${label} ${index + 1}`} invalid={Boolean(fieldState.error)} value={doc.value} disabled={lock}
                  onChange={(value) => { setSharedTaskValue(form, taskIndex, `Content.${index}.Doc`, value); if (fieldState.error) form.clearErrors(`${base}.Content.${index}.Doc`) }} />
              )} />
              <FieldError path={`${at}.Doc`} />
            </>}
            {block.Type === "embed" && <>
              <Field path={`${at}.Url`} label={t("ed.b.block.link")} required>
                <TextControl path={`${at}.Url`} ariaLabel={t("ed.b.block.link")} disabled={lock} placeholder={t("ed.b.block.linkPlaceholder")} onValue={(value) => setSharedTaskValue(form, taskIndex, `Content.${index}.Url`, value)} />
              </Field>
              {block.Url && !parseVideoLink(block.Url) && <p role="alert" className="text-xs font-medium text-destructive">{t("ed.b.val.videoLink")}</p>}
              <Field path={`${at}.Title`} label={t("ed.b.block.title")}>
                <TextControl path={`${at}.Title`} ariaLabel={t("ed.b.block.title")} disabled={lock} maxLength={120} onValue={(value) => setSharedTaskValue(form, taskIndex, `Content.${index}.Title`, value)} />
              </Field>
            </>}
            {block.Type === "file" && <>
              <FileBlock name={block.Name} disabled={lock} onFile={(file) => stored(taskKey, block.Key, file)} />
              <FieldError path={`${at}.FileID`} />
            </>}
            {(block.Type === "image" || block.Type === "video") && <>
              {block.FileID && (block.Type === "image"
                // eslint-disable-next-line @next/next/no-img-element -- a stored file of the API, not a static asset.
                ? <img src={exerciseInlineURL(block.FileID)} alt={block.Alt} className="max-h-64 max-w-full rounded-md border border-border" />
                : <video src={exerciseInlineURL(block.FileID)} controls preload="metadata" className="max-h-64 w-full rounded-md border border-border" />)}
              <FileBlock name="" picked={Boolean(block.FileID)} media={MEDIA[block.Type]} disabled={lock} onFile={(file) => stored(taskKey, block.Key, file)} />
              <FieldError path={`${at}.FileID`} />
              {block.Type === "image"
                ? <Field path={`${at}.Alt`} label={t("ed.b.block.alt")}><TextControl path={`${at}.Alt`} ariaLabel={t("ed.b.block.alt")} disabled={lock} maxLength={200} onValue={(value) => setSharedTaskValue(form, taskIndex, `Content.${index}.Alt`, value)} /></Field>
                : <Field path={`${at}.Title`} label={t("ed.b.block.title")}><TextControl path={`${at}.Title`} ariaLabel={t("ed.b.block.title")} disabled={lock} maxLength={120} onValue={(value) => setSharedTaskValue(form, taskIndex, `Content.${index}.Title`, value)} /></Field>}
            </>}
          </div>
        })}
      </div>
      <FieldError path={`${base}.Content`} />
      {!lock && fields.length < MAX_CONTENT_BLOCKS && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="sm">{t("ed.b.block.add")}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {ADDABLE.map((type) => <DropdownMenuItem key={type} onSelect={() => { const added = emptyBlock(type); change((list) => [...list, { ...added }]) }}>{t(`ed.b.block.${type}`)}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>}
    </section>
    {files.length > 0 && <><Separator /><AttachmentList ref={attachments} variantIndex={variantIndex} taskIndex={taskIndex} disabled={disabled} /></>}
    <Separator />
    <RequiresSection variantIndex={variantIndex} taskIndex={taskIndex} disabled={lock} />
  </div>
}

function FileBlock({ name, picked: has = Boolean(name), media, disabled, onFile }: { name: string; picked?: boolean; media?: (typeof MEDIA)[keyof typeof MEDIA]; disabled: boolean; onFile: (file: { FileID: string; Name: string }) => void }) {
  const exerciseId = useExerciseId()
  const id = useId()
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState("")
  async function picked(file: File | null) {
    if (!file) return
    setError("")
    // Refused before the bytes go up; the server checks the content again on save.
    if (media && !(media.accept as readonly string[]).includes(file.type)) return setError(t(media === MEDIA.image ? "ed.b.block.imageType" : "ed.b.block.videoType"))
    if (media && file.size > media.max) return setError(t("ed.b.block.tooBig", { max: media.max / 1024 / 1024 }))
    setBusy(0)
    try {
      onFile(await uploadExerciseAttachment(exerciseId, file, setBusy))
    } catch (failure) {
      setError(exerciseErrorMessage(failure))
    } finally {
      setBusy(null)
    }
  }
  return <div className="space-y-1">
    <div className="flex flex-wrap items-center gap-2">
      {name && <span className="min-w-0 break-all text-sm">{name}</span>}
      {!disabled && <>
        {busy !== null && <Button type="button" variant="outline" size="sm" disabled><Spinner size="sm" />{t("admin.exFiles.uploadingProgress", { percent: busy })}</Button>}
        {/* The file is dropped here or chosen; the input is emptied, so the same file can be chosen again. */}
        <FileInput id={id} disabled={busy !== null} className={busy !== null ? "hidden" : "min-w-0 flex-1"} data-testid="block-file-input" accept={media?.accept.join(",")} file={null} onFile={(file) => void picked(file)}
          onClick={(event) => { event.currentTarget.value = "" }} chooseLabel={t(has ? "ed.b.block.replaceFile" : "ed.b.block.pickFile")}
          hint={media === MEDIA.image ? t("ed.b.block.imageLimits", { max: MEDIA.image.max / 1024 / 1024 }) : media === MEDIA.video ? t("ed.b.block.videoLimits", { max: MEDIA.video.max / 1024 / 1024 }) : t("ed.b.block.dropFile")} />
      </>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>
}
