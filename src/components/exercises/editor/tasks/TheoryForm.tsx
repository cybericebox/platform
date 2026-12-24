"use client"

import { useT } from "@/i18n/useT"
import { useRef } from "react"
import { get, useFormContext, useWatch } from "react-hook-form"
import { FieldLabel } from "@/components/ui/field-label"
import type { ContentFormValues } from "@/lib/editor/content"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { AttachmentList, type AttachmentListHandle } from "../../AttachmentList"
import { useEditor } from "../context"
import { FieldError, fieldProps, useErrorsAt, useFieldError } from "../fieldErrors"
import { RequiresSection } from "./RequiresSection"
import { Separator } from "./Separator"
import { Field, TextControl } from "./fields"
import { setSharedTaskValue, updateSharedTask } from "./taskShared"
import { TheoryEditor } from "./theory/TheoryEditor"
import { contentSignature } from "./theory/theoryDocument"

/** “Theory”: a name, the content in one field and what it opens after. Nothing is answered. The list of files for
 *  participants shows only when an imported task already has some. */
export function TheoryForm({ variantIndex, taskIndex }: { variantIndex: number; taskIndex: number }) {
  const t = useT()
  const form = useFormContext<DraftFormValues>()
  const { reading, disabled, baseIndex } = useEditor()
  const lock = disabled || baseIndex >= 0
  const base = `Variants.${variantIndex}.Tasks.${taskIndex}` as const
  const attachments = useRef<AttachmentListHandle>(null)
  const files = useWatch({ control: form.control, name: `${base}.Attachments` }) ?? []
  const blocks = useWatch({ control: form.control, name: `${base}.Content` }) ?? []
  const listError = useFieldError(`${base}.Content`)
  // The only task has nothing to open after; a module that is viewed shows the rule only when there is one.
  const requires = useWatch({ control: form.control, name: `${base}.Requires` }) ?? []
  const taskCount = (useWatch({ control: form.control, name: `Variants.${variantIndex}.Tasks` }) ?? []).length
  const taskKey = useWatch({ control: form.control, name: `${base}.Key` })
  const errors = useErrorsAt(`${base}.Content`)
  const textErrors = blocks.flatMap((block, index) => (block.Type === "text" && get(errors, `${base}.Content.${index}.Doc`) ? [index] : []))

  // The blocks are the same in every variant: a change writes into all of them.
  const write = (index: number, content: ContentFormValues[]) => updateSharedTask(form, index, (task) => ({ ...task, Content: content }))
  const change = (next: ContentFormValues[]) => {
    // A server error names a block by its place: it goes away when its block changes, or all of them when places move.
    const moved = next.length !== blocks.length || next.some((block, index) => block.Type !== blocks[index].Type)
    if (moved) form.clearErrors(`${base}.Content`)
    else next.forEach((block, index) => { if (contentSignature([block]) !== contentSignature([blocks[index]])) form.clearErrors(`${base}.Content.${index}`) })
    write(taskIndex, next)
  }
  // An upload ends later: the task and the block are found again by their keys (either may have moved or be gone).
  const stored = (key: string, change: Partial<ContentFormValues>) => {
    const index = form.getValues(`Variants.${variantIndex}.Tasks`).findIndex((task) => task.Key === taskKey)
    if (index >= 0) write(index, form.getValues(`Variants.${variantIndex}.Tasks.${index}.Content`).map((item) => (item.Key === key ? { ...item, ...change } : item)))
  }

  return <div className="subtask-form" data-reading={reading || undefined}>
    <section className="subtask-fields">
      <Field path={`${base}.Name`} label={t("ed.b.theory.name")} required help={{ intro: t("ed.b.theory.name.help"), default: t("ed.b.name.default") }}>
        <TextControl path={`${base}.Name`} ariaLabel={t("ed.b.theory.name")} disabled={lock} maxLength={60} onValue={(value) => setSharedTaskValue(form, taskIndex, "Name", value)} />
      </Field>
    </section>
    <Separator />
    <section className="subtask-section space-y-3" aria-labelledby={`${base}-content`}>
      <FieldLabel as="h4" id={`${base}-content`} text={t("ed.b.theory.content")} labelClassName="text-sm" required help={{ intro: t("ed.b.theory.content.help"), default: t("ed.b.theory.content.default") }} />
      <div {...fieldProps(`${base}.Content`, listError)} tabIndex={-1} className="space-y-2 focus-visible:outline-none">
        <TheoryEditor key={`${variantIndex}-${taskKey}`} base={`${base}.Content`} blocks={blocks} disabled={lock} invalid={Boolean(listError) || textErrors.length > 0}
          ariaLabel={t("ed.b.theory.content")} onChange={change} onStored={stored} />
        {textErrors.map((index) => <FieldError key={index} path={`${base}.Content.${index}.Doc`} />)}
      </div>
      <FieldError path={`${base}.Content`} />
    </section>
    {files.length > 0 && <><Separator /><AttachmentList ref={attachments} variantIndex={variantIndex} taskIndex={taskIndex} disabled={disabled} /></>}
    {(requires.length > 0 || (!reading && taskCount > 1)) && <><Separator /><RequiresSection variantIndex={variantIndex} taskIndex={taskIndex} disabled={lock} /></>}
  </div>
}
