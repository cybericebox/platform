"use client"

/**
 * The email body block editor, one for every site.
 *
 * STABLE KEYS: each block gets a UUID stored alongside the controlled value. All mutations (add / delete / reorder)
 * update the keys together with `onChange`, so keys are never derived from content or array index and reordering
 * preserves the mounted RichTextEditor state (Lexical is mount-initialised / uncontrolled after mount).
 *
 * What differs by site is given by the caller: where an image is uploaded and read from, and whether selected blocks
 * can be saved as a shared block (`onSavePreset`).
 */

import {NumberField} from "@ui/controls/number-field"
import { useT } from "@host/i18n/useT"
import { useEffect, useId, useRef, useState } from "react"
import { ArrowDown, ArrowUp, ChevronRight, Save, Trash2, Upload } from "lucide-react"
import { cn } from "@host/utils/cn"
import { tPlural } from "@host/i18n/plural"
import { errorOr } from "@host/i18n/apiError"
import { Button, dangerIconClass } from "@host/components/ui/button"
import { Input } from "@host/components/ui/input"
import { Checkbox } from "@host/components/ui/checkbox"
import { FieldLabel } from "@host/components/ui/field-label"
import { fitImage, fitImageMaxSide } from "@host/utils/fitImage"
import { SelectMenu } from "@ui/controls/select-menu"
import { RichTextEditor } from "./RichTextEditor"
import { VariableRichText } from "./VariableRichText"
import { defaultBlockForType, type BlockPreset, type ButtonBlock, type EmailBodyBlock, type FactsBlock, type ImageBlock, type LogoBlock, type PresetBlock } from "./emailBlocks"
import type { VariableDef } from "./variableUtils"

export type BlockEditorProps = {
  value: EmailBodyBlock[]
  onChange: (blocks: EmailBodyBlock[]) => void
  variables?: VariableDef[]
  presets: BlockPreset[]
  /** Uploads an image and resolves to the file id. */
  onUploadImage: (file: File) => Promise<string>
  imageURL: (fileID: string) => string
  /** Lets selected blocks be saved as a shared block. A rejected promise keeps the name form open. */
  onSavePreset?: (blocks: EmailBodyBlock[], name: string) => Promise<void>
  disabled?: boolean
  /** Block types that cannot be added (a broadcast has no draft to upload images to). */
  hiddenBlocks?: Array<EmailBodyBlock["type"]>
  error?: string
}

type BlockType = EmailBodyBlock["type"]

const BLOCK_LABEL_KEYS: Record<BlockType, string> = {
  rich_text: "ui.tpl.editor.block.richText",
  button: "ui.tpl.editor.block.button",
  image: "ui.tpl.editor.block.image",
  divider: "ui.tpl.editor.block.divider",
  preset: "ui.tpl.editor.block.preset",
  logo: "ui.tpl.editor.block.logo",
  facts: "ui.tpl.editor.block.facts",
}

const ADD_BLOCK_ARIA_KEYS: Record<BlockType, string> = {
  rich_text: "ui.tpl.editor.addTextBlock",
  button: "ui.tpl.editor.addButtonBlock",
  image: "ui.tpl.editor.addImageBlock",
  divider: "ui.tpl.editor.addDividerBlock",
  preset: "ui.tpl.editor.block.preset",
  logo: "ui.tpl.editor.addLogoBlock",
  facts: "ui.tpl.editor.addFactsBlock",
}

const BLOCK_PILL_STYLES: Record<BlockType, string> = {
  rich_text: "bg-(--ib-soft) text-(--ib-action)",
  button: "bg-(--ib-soft) text-(--ib-ink)",
  image: "bg-(--ib-soft) text-(--ib-dim)",
  divider: "bg-(--ib-soft) text-(--ib-dim)",
  preset: "bg-(--ib-soft) text-(--ib-action)",
  logo: "bg-(--ib-soft) text-(--ib-dim)",
  facts: "bg-(--ib-soft) text-(--ib-dim)",
}

const ADD_BLOCK_TYPES: BlockType[] = ["rich_text", "button", "image", "divider", "logo", "facts"]

const ALIGNS = ["left", "center", "right"] as const
type Align = (typeof ALIGNS)[number]

function newKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function BlockEditor({ value, onChange, variables, presets, onUploadImage, imageURL, onSavePreset, disabled = false, hiddenBlocks = [], error }: BlockEditorProps) {
  const t = useT()
  const id = useId()
  // Keys follow internal add/remove/reorder operations. For a parent-initiated length change they are adjusted before
  // the children render, so mounted editors keep their identity.
  const [keyState, setKeyState] = useState(() => ({ value, keys: value.map(newKey) }))
  if (keyState.value !== value) setKeyState({ value, keys: value.map((_, index) => keyState.keys[index] ?? newKey()) })

  // "Latest" refs for the async upload continuation: a completion that runs after a reorder or delete reads the current
  // value and keys, never a snapshot from when the upload started.
  const latestValueRef = useRef(value)
  const latestKeysRef = useRef(keyState.keys)
  useEffect(() => {
    latestValueRef.current = value
    latestKeysRef.current = keyState.keys
  })

  // One block is open at a time, the others are a line each; a single block needs no click, a read-only body is all open.
  const [openKey, setOpenKey] = useState<string | null>(() => (value.length === 1 ? keyState.keys[0] : null))
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [showSaveForm, setShowSaveForm] = useState(false)
  const [presetName, setPresetName] = useState("")
  const [savingPreset, setSavingPreset] = useState(false)
  const [uploads, setUploads] = useState<Record<string, { uploading: boolean; error: string | null }>>({})
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const canSavePreset = !!onSavePreset && !disabled

  const upload = async (key: string, file: File) => {
    setUploads((prev) => ({ ...prev, [key]: { uploading: true, error: null } }))
    try {
      const fileID = await onUploadImage(await fitImage(file))
      const index = latestKeysRef.current.indexOf(key)
      const current = index === -1 ? undefined : latestValueRef.current[index]
      // Block gone (removed while uploading) or no longer an image block: drop the result.
      if (current && current.type === "image") onChange(latestValueRef.current.map((b, i) => (i === index ? { ...current, file_id: fileID, url: undefined } : b)))
      setUploads((prev) => ({ ...prev, [key]: { uploading: false, error: null } }))
    } catch (err) {
      setUploads((prev) => ({ ...prev, [key]: { uploading: false, error: errorOr(err, t("ui.tpl.editor.imageError")) } }))
    }
  }

  const append = (block: EmailBodyBlock) => {
    const next = [...value, block]
    const key = newKey()
    setKeyState({ value: next, keys: [...keyState.keys, key] })
    setOpenKey(key)
    onChange(next)
  }
  const addPreset = (preset: BlockPreset) => append({ type: "preset", preset_id: preset.ID, name: preset.Name })
  const updateBlock = (i: number, updated: EmailBodyBlock) => onChange(value.map((b, index) => (index === i ? updated : b)))

  const removeBlock = (i: number) => {
    const next = value.filter((_, index) => index !== i)
    setKeyState({ value: next, keys: keyState.keys.filter((_, index) => index !== i) })
    onChange(next)
    setSelected(new Set())
  }

  const moveBlock = (i: number, direction: -1 | 1) => {
    const j = i + direction
    if (j < 0 || j >= value.length) return
    const blocks = [...value]
    const keys = [...keyState.keys]
    ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    ;[keys[i], keys[j]] = [keys[j], keys[i]]
    setKeyState({ value: blocks, keys })
    onChange(blocks)
    setSelected(new Set())
  }

  const savePreset = async () => {
    if (!onSavePreset || !presetName.trim()) return
    setSavingPreset(true)
    try {
      await onSavePreset(value.filter((_, i) => selected.has(i)), presetName.trim())
      setShowSaveForm(false)
      setPresetName("")
      setSelected(new Set())
    } catch {
      // The caller has said what failed; the form stays with the typed name.
    } finally {
      setSavingPreset(false)
    }
  }

  const alignOptions = ALIGNS.map((align) => ({ value: align, label: t(`ui.tpl.editor.align${align[0].toUpperCase()}${align.slice(1)}`) }))
  const alignField = (label: string, help: string, current: Align, onSelect: (align: Align) => void) => (
    <div>
      <FieldLabel help={help}>{label}</FieldLabel>
      <SelectMenu value={current} onChange={(next) => onSelect(next as Align)} ariaLabel={label} disabled={disabled} options={alignOptions} className="w-full" />
    </div>
  )
  const presetLabel = (preset: BlockPreset) => t("ui.tpl.editor.presetOption", { name: preset.Name, blocks: tPlural("ui.tpl.editor.blocksCountN", preset.Blocks.length) })
  // What tells one closed row from another: the first words of its text, the label of its button or image.
  const excerpt = (block: EmailBodyBlock) => {
    if (block.type === "button") return block.label
    if (block.type === "image") return block.alt ?? ""
    if (block.type === "preset") return block.name ?? ""
    if (block.type !== "rich_text") return ""
    const words = (node: { text?: string; children?: unknown[] } | undefined): string => node?.text ?? (node?.children ?? []).map((child) => words(child as typeof node)).join("")
    const root = (block.content as { root?: { children?: { text?: string; children?: unknown[] }[] } } | undefined)?.root
    return words(root?.children?.[0])
  }
  const incomplete = (block: EmailBodyBlock) => !disabled && block.type === "button" && (!block.label?.trim() || !block.url?.trim())
  const required = (filled: string) => (!disabled && !filled.trim() ? t("ui.tpl.editor.fieldRequired") : undefined)

  return (
    <div className="space-y-3" role="group" aria-label={t("ui.tpl.editor.body")} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}>
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-(--ib-danger)">{error}</p>}
      {canSavePreset && selected.size > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-(--ib-line) bg-(--ib-soft) px-4 py-2.5">
          <span className="flex-1 text-sm font-medium text-(--ib-ink)">{t("ui.tpl.editor.blocksSelectedN", { count: selected.size })}</span>
          <Button type="button" variant="ghost" onClick={() => { setSelected(new Set()); setShowSaveForm(false) }}>{t("ui.tpl.editor.clearSelection")}</Button>
          {!showSaveForm ? (
            <Button type="button" variant="secondary" onClick={() => setShowSaveForm(true)}>
              <Save className="h-3.5 w-3.5" />
              {t("ui.tpl.editor.savePreset")}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Input value={presetName} onChange={(e) => setPresetName(e.target.value)} aria-label={t("ui.tpl.editor.presetNamePlaceholder")} placeholder={t("ui.tpl.editor.presetNamePlaceholder")}
                className="w-40" onKeyDown={(e) => { if (e.key === "Enter") void savePreset() }} />
              <Button type="button" busy={savingPreset} busyLabel={t("ui.tpl.editor.saving")} disabled={!presetName.trim()} onClick={() => void savePreset()}>{t("ui.tpl.editor.save")}</Button>
              <Button type="button" variant="ghost" onClick={() => { setShowSaveForm(false); setPresetName("") }}>{t("ui.tpl.editor.cancel")}</Button>
            </div>
          )}
        </div>
      )}

      {value.map((block, i) => {
        const key = keyState.keys[i]
        const field = (name: string) => `${id}-${key}-${name}`
        const open = disabled || openKey === key
        const name = t(BLOCK_LABEL_KEYS[block.type] ?? block.type)
        return (
          <div key={key} data-testid="block-item" className="group rounded-xl border border-(--ib-line) bg-(--ib-surface)">
            <div className="flex min-h-(--ib-control-h) items-center gap-2 px-3 py-1">
              {canSavePreset && <Checkbox checked={selected.has(i)} onChange={(e) => {
                const next = new Set(selected)
                if (e.target.checked) next.add(i)
                else next.delete(i)
                setSelected(next)
              }} />}
              <button type="button" aria-expanded={open} aria-controls={field("fields")} disabled={disabled} onClick={() => setOpenKey(open ? null : key)}
                className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left focus-visible:outline-2 focus-visible:outline-(--ib-action)">
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", BLOCK_PILL_STYLES[block.type] ?? "bg-(--ib-soft) text-(--ib-dim)")}>{name}</span>
                {!open && <span className={cn("min-w-0 flex-1 truncate text-xs", incomplete(block) ? "text-(--ib-danger)" : "text-(--ib-dim)")}>
                  {incomplete(block) ? t("ui.tpl.editor.fieldRequired") : excerpt(block)}
                </span>}
                {!disabled && <ChevronRight className={cn("ml-auto h-4 w-4 shrink-0 text-(--ib-dim)", open && "rotate-90")} aria-hidden />}
              </button>
              {!disabled && open && (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => moveBlock(i, -1)} disabled={i === 0} aria-label={t("ui.tpl.editor.moveBlockUp")}
                    className="rounded-lg p-1.5 transition-colors hover:bg-(--ib-soft) disabled:opacity-30">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => moveBlock(i, 1)} disabled={i === value.length - 1} aria-label={t("ui.tpl.editor.moveBlockDown")}
                    className="rounded-lg p-1.5 transition-colors hover:bg-(--ib-soft) disabled:opacity-30">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => removeBlock(i)} aria-label={t("ui.tpl.editor.removeBlock")}
                    className={cn("rounded-lg p-1.5 text-(--ib-dim) transition-colors", dangerIconClass)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
            {/* Always mounted: a closed editor keeps its text and undo history. */}
            <div id={field("fields")} hidden={!open} className="px-3 pb-3">

            {block.type === "rich_text" && (
              <RichTextEditor
                showVariableNames
                className="[&_[data-notif-variable]]:border-transparent [&_[data-notif-variable]]:bg-[var(--ib-warn-bg)] [&_[data-notif-variable]]:text-[var(--ib-warn)]"
                disabled={disabled}
                value={block.content}
                onChange={(state) => updateBlock(i, { ...block, content: state as typeof block.content })}
                variables={variables}
                placeholder={t("ui.tpl.editor.richTextPlaceholder")}
              />
            )}

            {block.type === "button" && (
              <div className="space-y-3">
                {/* The same field as the subject: a variable stands in it as a chip, not in braces. */}
                <div>
                  <FieldLabel required help={t("ui.tpl.editor.buttonTextHelp")}>{t("ui.tpl.editor.buttonText")}</FieldLabel>
                  <VariableRichText dotted required disabled={disabled} variables={variables} value={(block as ButtonBlock).label} ariaLabel={t("ui.tpl.editor.buttonText")}
                    placeholder={t("ui.tpl.editor.buttonLabelPlaceholder")} error={required((block as ButtonBlock).label ?? "")}
                    onChange={(label) => updateBlock(i, { ...(block as ButtonBlock), label })} />
                </div>
                <div>
                  <FieldLabel required help={t("ui.tpl.editor.buttonLinkHelp")}>{t("ui.tpl.editor.buttonLink")}</FieldLabel>
                  <VariableRichText dotted required disabled={disabled} variables={variables} value={(block as ButtonBlock).url} ariaLabel={t("ui.tpl.editor.buttonLink")}
                    placeholder="https://…" error={required((block as ButtonBlock).url ?? "")}
                    onChange={(url) => updateBlock(i, { ...(block as ButtonBlock), url })} />
                </div>
                {alignField(t("ui.tpl.editor.alignment"), t("ui.tpl.editor.buttonAlignHelp"), (block as ButtonBlock).align ?? "center",
                  (align) => updateBlock(i, { ...(block as ButtonBlock), align }))}
              </div>
            )}

            {block.type === "divider" && <div className="my-1 border-t border-(--ib-line)" aria-hidden />}

            {block.type === "image" && (
              <div className="space-y-3">
                {/* A plain URL or an uploaded file: the two are mutually exclusive. */}
                <div>
                  <FieldLabel htmlFor={field("image")} help={`${t("ui.tpl.editor.imageUrlHelp")}\n\n${t("ui.tpl.editor.autoShrink", { side: fitImageMaxSide })}`}>{t("ui.tpl.editor.imageUrl")}</FieldLabel>
                  <Input id={field("image")} disabled={disabled} value={(block as ImageBlock).url ?? ""} placeholder="https://example.com/image.png"
                    onChange={(e) => updateBlock(i, { ...(block as ImageBlock), url: e.target.value, file_id: undefined })} />
                </div>
                <div className="flex items-center gap-2">
                  <input ref={(el) => { fileInputRefs.current[key] = el }} type="file" accept="image/png,image/jpeg,image/gif" data-testid="image-file-input" className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ""
                      if (file) void upload(key, file)
                    }} />
                  <Button type="button" variant="outline" disabled={disabled} aria-invalid={Boolean(uploads[key]?.error)} aria-describedby={uploads[key]?.error ? field("upload-error") : undefined}
                    busy={!!uploads[key]?.uploading} busyLabel={t("ui.tpl.editor.uploading")} onClick={() => fileInputRefs.current[key]?.click()}>
                    {!uploads[key]?.uploading && <Upload className="h-3.5 w-3.5" />}
                    {t("ui.tpl.editor.uploadImage")}
                  </Button>
                  {(block as ImageBlock).file_id && <img src={imageURL((block as ImageBlock).file_id!)} alt="" className="h-10 w-10 rounded-md border border-(--ib-line) object-cover" />}
                </div>
                {uploads[key]?.error && <p id={field("upload-error")} role="alert" className="text-xs text-(--ib-danger)">{uploads[key]?.error}</p>}
                <div>
                  <FieldLabel htmlFor={field("alt")} help={t("ui.tpl.editor.imageAltHelp")}>{t("ui.tpl.editor.imageAlt")}</FieldLabel>
                  <Input id={field("alt")} disabled={disabled} value={(block as ImageBlock).alt ?? ""} placeholder={t("ui.tpl.editor.altPlaceholder")}
                    onChange={(e) => updateBlock(i, { ...(block as ImageBlock), alt: e.target.value })} />
                </div>
                {alignField(t("ui.tpl.editor.alignment"), t("ui.tpl.editor.imageAlignHelp"), ((block as ImageBlock).align ?? "center") as Align,
                  (align) => updateBlock(i, { ...(block as ImageBlock), align }))}
              </div>
            )}

            {block.type === "facts" && (
              <div className="space-y-2">
                {(block as FactsBlock).items.map((item, row) => (
                  <div key={row} className="ib-fact-row flex items-center gap-2">
                    {(["label", "value"] as const).map((part) => <div key={part} className="min-w-0 flex-1">
                      <VariableRichText dotted disabled={disabled} variables={variables} value={item[part]} placeholder={t(part === "label" ? "ui.tpl.editor.factLabelPlaceholder" : "ui.tpl.editor.factValuePlaceholder")}
                        onChange={(text) => updateBlock(i, { ...(block as FactsBlock), items: (block as FactsBlock).items.map((it, k) => (k === row ? { ...it, [part]: text } : it)) })} />
                    </div>)}
                    {!disabled && <Button type="button" variant="ghost" className={dangerIconClass} aria-label={t("ui.tpl.editor.removeFactRow")}
                      onClick={() => updateBlock(i, { ...(block as FactsBlock), items: (block as FactsBlock).items.filter((_, k) => k !== row) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>}
                  </div>
                ))}
                {!disabled && <Button type="button" variant="outline" onClick={() => updateBlock(i, { ...(block as FactsBlock), items: [...(block as FactsBlock).items, { label: "", value: "" }] })}>
                  {t("ui.tpl.editor.addFactRow")}
                </Button>}
              </div>
            )}

            {block.type === "logo" && (
              <div className="space-y-3">
                {alignField(t("ui.tpl.editor.alignment"), t("ui.tpl.editor.logoAlignHelp"), (block as LogoBlock).align ?? "center",
                  (align) => updateBlock(i, { ...(block as LogoBlock), align }))}
                <div>
                  <FieldLabel htmlFor={field("logo")} help={t("ui.tpl.editor.logoWidthHelp")}>{t("ui.tpl.editor.logoWidth")}</FieldLabel>
                  <NumberField id={field("logo")} min={16} max={600} disabled={disabled} value={(block as LogoBlock).width_px ?? 64}
                    onChange={(e) => updateBlock(i, { ...(block as LogoBlock), width_px: parseInt(e.target.value, 10) || 64 })} />
                </div>
              </div>
            )}

            {block.type === "preset" && (
              <div>
                <FieldLabel help={t("ui.tpl.editor.presetHelp")}>{t("ui.tpl.editor.block.preset")}</FieldLabel>
                <SelectMenu value={(block as PresetBlock).preset_id} ariaLabel={t("ui.tpl.editor.selectPreset")} placeholder={t("ui.tpl.editor.selectPreset")} disabled={disabled} className="w-full"
                  options={presets.map((preset) => ({ value: preset.ID, label: presetLabel(preset) }))}
                  onChange={(next) => {
                    const preset = presets.find((p) => p.ID === next)
                    if (preset) updateBlock(i, { type: "preset", preset_id: preset.ID, name: preset.Name })
                  }} />
              </div>
            )}
            </div>
          </div>
        )
      })}

      {!disabled && (
        <div className="mt-4 rounded-xl border border-dashed border-(--ib-line) p-4">
          <div className="mb-3 text-xs font-semibold text-(--ib-dim)">{t("ui.tpl.editor.addBlock")}</div>
          <div className="flex flex-wrap gap-2">
            {ADD_BLOCK_TYPES.filter((type) => !hiddenBlocks.includes(type)).map((type) => (
              <Button key={type} type="button" variant="outline" aria-label={t(ADD_BLOCK_ARIA_KEYS[type])} onClick={() => append(defaultBlockForType(type))}>
                {t(BLOCK_LABEL_KEYS[type])}
              </Button>
            ))}
          </div>
          {presets.length > 0 && (
            <div className="mt-4 border-t border-(--ib-line) pt-3">
              <FieldLabel help={t("ui.tpl.editor.presetHelp")}>{t("ui.tpl.editor.sharedPresets")}</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {presets.map((preset) => (
                  <Button key={preset.ID} type="button" variant="outline" onClick={() => addPreset(preset)}>{presetLabel(preset)}</Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default BlockEditor
