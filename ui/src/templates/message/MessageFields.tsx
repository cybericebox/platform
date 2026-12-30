"use client"

/**
 * The message of a broadcast, one form for every site: the composer and the saved template use it, so a template holds
 * exactly what a broadcast sends. The site keeps the draft, checks it and says where the variables and shared blocks
 * come from.
 */

import type { FocusEvent, ReactNode } from "react"
import { useT } from "@host/i18n/useT"
import { FieldLabel } from "@host/components/ui/field-label"
import { BlockEditor } from "../editor/BlockEditor"
import { InAppBodyEditor } from "../editor/InAppBodyEditor"
import { VariableRichText } from "../editor/VariableRichText"
import type { BlockPreset, EmailBodyBlock } from "../editor/emailBlocks"
import type { VariableDef } from "../editor/variableUtils"

export type MessageValue = {
  email: boolean
  inApp: boolean
  subject: string
  preheader: string
  body: EmailBodyBlock[]
  title: string
  inAppBody: string
  link: string
}

export type MessageFieldName = "subject" | "preheader" | "body" | "title" | "inAppBody" | "link"

type Props = {
  value: MessageValue
  onChange: (patch: Partial<MessageValue>) => void
  variables: VariableDef[]
  errors?: Partial<Record<MessageFieldName, string>>
  /** Focus has left a field. */
  onLeave?: (field: MessageFieldName, event: FocusEvent<HTMLElement>) => void
  /** One channel only, on a step named after it: no headings. */
  part?: "email" | "inApp"
  presets?: BlockPreset[]
  /** What else a site has for the letter (its styling), under the body. */
  emailExtra?: ReactNode
}

// A message has no draft to upload pictures to.
const HIDDEN_BLOCKS: EmailBodyBlock["type"][] = ["image"]
const noUpload = () => Promise.reject(new Error("images are not supported"))
const noImage = () => ""

export function MessageFields({ value, onChange, variables, errors = {}, onLeave, part, presets = [], emailExtra }: Props) {
  const t = useT()
  const leave = (field: MessageFieldName) => (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave?.(field, event)
  }
  const heading = (title: string) => !part && <p className="text-sm font-semibold text-(--ib-ink)">{title}</p>

  const line = (field: "subject" | "preheader" | "title" | "link", label: string, help: string, placeholder: string, required = false) => (
    <div onBlur={leave(field)}>
      <FieldLabel required={required} help={help}>{label}</FieldLabel>
      <VariableRichText dotted required={required} variables={variables} value={value[field]} ariaLabel={label} placeholder={placeholder} error={errors[field]}
        onChange={(next) => onChange({ [field]: next })} />
    </div>
  )

  return <>
    {value.email && part !== "inApp" && <section className="space-y-4" aria-label={t("ui.notif.broadcast.emailPart")}>
      {heading(t("ui.notif.broadcast.emailPart"))}
      {line("subject", t("ui.tpl.preview.subject"), t("ui.tpl.message.subjectHelp"), t("ui.tpl.preview.subject"), true)}
      {line("preheader", t("ui.tpl.preview.preheader"), t("ui.notif.broadcast.preheaderHelp"), t("ui.tpl.message.optional"))}
      <div onBlur={leave("body")}>
        <FieldLabel required help={t("ui.notif.broadcast.noImages")}>{t("ui.tpl.editor.body")}</FieldLabel>
        <BlockEditor value={value.body} error={errors.body} variables={variables} presets={presets} hiddenBlocks={HIDDEN_BLOCKS} onUploadImage={noUpload} imageURL={noImage}
          onChange={(body) => onChange({ body })} />
      </div>
      {emailExtra}
    </section>}

    {value.inApp && part !== "email" && <section className="space-y-4" aria-label={t("ui.notif.broadcast.inAppPart")}>
      {heading(t("ui.notif.broadcast.inAppPart"))}
      {line("title", t("ui.tpl.inapp.title"), t("ui.tpl.inapp.titleHelp"), t("ui.tpl.inapp.title"), true)}
      <div onBlur={leave("inAppBody")}>
        <FieldLabel help={t("ui.tpl.inapp.bodyHelp")}>{t("ui.tpl.inapp.body")}</FieldLabel>
        <InAppBodyEditor variables={variables} value={value.inAppBody} error={errors.inAppBody} onChange={(inAppBody) => onChange({ inAppBody })} />
      </div>
      {line("link", t("ui.tpl.inapp.link"), t("ui.tpl.message.linkHelp"), t("ui.tpl.inapp.linkPlaceholder"))}
    </section>}
  </>
}
