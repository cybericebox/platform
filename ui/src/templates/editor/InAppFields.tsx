"use client"

/** The fields of an on-site message template, one form for every site: the site keeps the draft and checks it. */

import {NumberField} from "@ui/controls/number-field"
import { useId } from "react"
import * as Tabs from "@radix-ui/react-tabs"
import { Trash2 } from "lucide-react"
import { useT } from "@host/i18n/useT"
import { Button, dangerIconClass } from "@host/components/ui/button"
import { Input } from "@host/components/ui/input"
import { FieldLabel } from "@host/components/ui/field-label"
import { InAppBodyEditor } from "./InAppBodyEditor"
import { NotificationAppearancePicker } from "./NotificationAppearancePicker"
import { VariableRichText } from "./VariableRichText"
import { POP_IN_MAX_SECONDS, POP_IN_MIN_SECONDS } from "./inAppOptions"
import type { VariableDef } from "./variableUtils"

export type InAppFieldsValue = {
  Title: string
  Body: string
  TitleEn: string
  BodyEn: string
  Link: string
  Icon: string
  Tone: string
  AccentColor: string
  AutoDismissMs: number | null
  Actions: { label: string; href: string }[]
}

export type InAppFieldsErrors = {
  title?: string
  body?: string
  titleEn?: string
  bodyEn?: string
  link?: string
  popIn?: string
  /** About the buttons as a whole. */
  action?: string
  /** Per button, by its place. */
  actions?: { label?: string; href?: string }[]
}

export type TextLang = "uk" | "en"

type Props = {
  value: InAppFieldsValue
  onChange: (patch: Partial<InAppFieldsValue>) => void
  textLang: TextLang
  onTextLang: (lang: TextLang) => void
  variables: VariableDef[]
  disabled?: boolean
  errors?: InAppFieldsErrors
  /** Changes when another text is loaded: the editors start over with it. */
  editorKey?: string | number
  /** A message of an old place of showing has no pop-in time: false hides the field. */
  popIn?: boolean
  /** Shown instead of the pop-in time. */
  popInNote?: string
  /** The page draws the language switch itself (in its own line). */
  languagesElsewhere?: boolean
}

const TAB = "rounded-md border border-transparent px-3 py-1 text-sm font-medium text-(--ib-dim) hover:text-(--ib-ink) focus-visible:outline-2 focus-visible:outline-(--ib-action) data-[state=active]:border-(--ib-line) data-[state=active]:bg-(--ib-surface) data-[state=active]:text-(--ib-ink)"

export function InAppFields({ value, onChange, textLang, onTextLang, variables, disabled = false, errors = {}, editorKey = "", popIn = true, popInNote, languagesElsewhere = false }: Props) {
  const t = useT()
  const id = useId()
  // Read-only fields are inert: nothing in them takes focus or input.
  const inert = disabled ? { inert: true, className: "space-y-5 opacity-60" } : { className: "space-y-5" }

  const text = (lang: TextLang) => {
    const en = lang === "en"
    const title = en ? value.TitleEn : value.Title
    const body = en ? value.BodyEn : value.Body
    return <>
      <div>
        <FieldLabel required={!en} help={t("ui.tpl.inapp.titleHelp")}>{t("ui.tpl.inapp.title")}</FieldLabel>
        <VariableRichText key={`title-${lang}-${editorKey}`} dotted variables={variables} value={title} error={en ? errors.titleEn : errors.title} disabled={disabled}
          ariaLabel={t("ui.tpl.inapp.title")} placeholder={t("ui.tpl.inapp.title")} onChange={(next) => onChange(en ? { TitleEn: next } : { Title: next })} />
      </div>
      <div>
        <FieldLabel required={!en} help={t("ui.tpl.inapp.bodyHelp")}>{t("ui.tpl.inapp.body")}</FieldLabel>
        <InAppBodyEditor key={`body-${lang}-${editorKey}`} variables={variables} value={body} error={en ? errors.bodyEn : errors.body} disabled={disabled}
          onChange={(next) => onChange(en ? { BodyEn: next } : { Body: next })} />
      </div>
    </>
  }

  const setAction = (i: number, part: "label" | "href", next: string) => onChange({ Actions: value.Actions.map((action, k) => (k === i ? { ...action, [part]: next } : action)) })

  return (
    <div data-testid="fields-wrapper" {...inert}>
      <Tabs.Root value={textLang} onValueChange={(next) => onTextLang(next as TextLang)}>
        {!languagesElsewhere && <Tabs.List aria-label={t("ui.tpl.inapp.textLanguage")} className="inline-flex gap-1 rounded-lg border border-(--ib-line) bg-(--ib-soft) p-0.5">
          <Tabs.Trigger value="uk" className={TAB}>{t("lang.uk")}</Tabs.Trigger>
          <Tabs.Trigger value="en" className={TAB}>{t("lang.en")}</Tabs.Trigger>
        </Tabs.List>}
        {/* Both stay mounted: an editor keeps its text and undo history while the other language is shown. */}
        <Tabs.Content value="uk" forceMount hidden={textLang !== "uk"} className="mt-4 space-y-5">{text("uk")}</Tabs.Content>
        <Tabs.Content value="en" forceMount hidden={textLang !== "en"} className="mt-4 space-y-5">
          <p className="text-xs text-(--ib-dim)">{t("ui.tpl.inapp.englishHint")}</p>
          {text("en")}
        </Tabs.Content>
      </Tabs.Root>

      <div>
        <FieldLabel help={t("ui.tpl.inapp.linkHelp")}>{t("ui.tpl.inapp.link")}</FieldLabel>
        <VariableRichText key={`link-${editorKey}`} dotted variables={variables} value={value.Link} error={errors.link} disabled={disabled}
          ariaLabel={t("ui.tpl.inapp.link")} placeholder={t("ui.tpl.inapp.linkPlaceholder")} onChange={(Link) => onChange({ Link })} />
      </div>

      <NotificationAppearancePicker icon={value.Icon} tone={value.Tone} accentColor={value.AccentColor} disabled={disabled}
        onChange={(next) => onChange({ Icon: next.icon, Tone: next.tone, AccentColor: next.accentColor })} />

      {popInNote && <p className="text-xs text-(--ib-warn)">{popInNote}</p>}
      {popIn && <div>
        <FieldLabel htmlFor={`${id}-popin`} help={t("ui.tpl.inapp.popInHelp", { min: POP_IN_MIN_SECONDS, max: POP_IN_MAX_SECONDS })}>{t("ui.tpl.inapp.popIn")}</FieldLabel>
        <div className="w-32"><NumberField id={`${id}-popin`} min={POP_IN_MIN_SECONDS} max={POP_IN_MAX_SECONDS} step={0.5} disabled={disabled} className="w-full"
          aria-invalid={!!errors.popIn || undefined} aria-describedby={errors.popIn ? `${id}-popin-error` : undefined} placeholder={t("ui.tpl.inapp.popInDefault")}
          value={value.AutoDismissMs === null ? "" : value.AutoDismissMs / 1000}
          onChange={(event) => onChange({ AutoDismissMs: event.target.value === "" ? null : Math.round(Number(event.target.value) * 1000) })} /></div>
        {errors.popIn && <p id={`${id}-popin-error`} role="alert" className="mt-1 text-xs text-(--ib-danger)">{errors.popIn}</p>}
      </div>}

      <div role="group" aria-label={t("ui.tpl.inapp.actions")} aria-invalid={!!errors.action || undefined} aria-describedby={errors.action ? `${id}-action-error` : undefined}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <FieldLabel help={t("ui.tpl.inapp.actionsHelp")}>{t("ui.tpl.inapp.actions")}</FieldLabel>
          {!disabled && value.Actions.length < 1 && <Button type="button" variant="outline" onClick={() => onChange({ Actions: [...value.Actions, { label: "", href: "" }] })}>{t("ui.tpl.inapp.addAction")}</Button>}
        </div>
        <div className="space-y-2">
          {value.Actions.map((action, i) => (
            <div key={i} className="grid min-w-0 grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              {(["label", "href"] as const).map((part) => {
                const error = errors.actions?.[i]?.[part]
                const errorID = `${id}-${part}-${i}`
                return <div key={part} className="min-w-0">
                  <Input value={action[part]} disabled={disabled} maxLength={part === "label" ? 60 : undefined} className="w-full"
                    aria-label={t(part === "label" ? "ui.tpl.inapp.actionLabelN" : "ui.tpl.inapp.actionHrefN", { n: i + 1 })}
                    placeholder={t(part === "label" ? "ui.tpl.inapp.actionLabel" : "ui.tpl.inapp.actionHref")}
                    aria-invalid={!!(error || errors.action) || undefined} aria-describedby={error ? errorID : errors.action ? `${id}-action-error` : undefined}
                    onChange={(event) => setAction(i, part, event.target.value)} />
                  {error && <p id={errorID} role="alert" className="mt-1 text-xs text-(--ib-danger)">{error}</p>}
                </div>
              })}
              {!disabled && <Button type="button" variant="ghost" className={dangerIconClass} aria-label={t("ui.tpl.inapp.removeAction")} onClick={() => onChange({ Actions: value.Actions.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" aria-hidden /></Button>}
            </div>
          ))}
          {errors.action && <p id={`${id}-action-error`} role="alert" className="text-xs text-(--ib-danger)">{errors.action}</p>}
        </div>
      </div>
    </div>
  )
}
