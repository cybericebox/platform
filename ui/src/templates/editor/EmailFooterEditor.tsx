"use client"

import { useState } from "react"
import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { Input } from "@host/components/ui/input"
import { FieldLabel } from "@host/components/ui/field-label"
import { SelectMenu } from "@ui/controls/select-menu"
import { BlockEditor, type BlockEditorProps } from "./BlockEditor"
import type { BlockPreset, EmailBodyBlock } from "./emailBlocks"

type Props = {
  presetId: string
  presets: BlockPreset[]
  readOnly: boolean
  onSelect: (id: string) => void
  /** Creating a new shared footer, where the site allows it. A rejected promise keeps the form open. */
  create?: Pick<BlockEditorProps, "variables" | "onUploadImage" | "imageURL"> & { onCreate: (name: string, blocks: EmailBodyBlock[]) => Promise<void> }
}

/** The closing block of the email: one of the shared footer blocks, or none. */
export function EmailFooterEditor({ presetId, presets, readOnly, onSelect, create }: Props) {
  const t = useT()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
  const [blocks, setBlocks] = useState<EmailBodyBlock[]>([])
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!create || !name.trim() || blocks.length === 0) return
    setSaving(true)
    try {
      await create.onCreate(name.trim(), blocks)
      setCreating(false)
      setName("")
      setBlocks([])
    } catch {
      // The caller has said what failed; the form keeps what was typed.
    } finally {
      setSaving(false)
    }
  }

  return <section className="rounded-lg border border-(--ib-line) bg-(--ib-surface) p-4">
    <FieldLabel help={t("ui.tpl.editor.footerHelp")}>{t("ui.tpl.editor.footer")}</FieldLabel>
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <div className="min-w-[220px] flex-1">
        <SelectMenu value={presetId} onChange={onSelect} ariaLabel={t("ui.tpl.editor.footerSelect")} disabled={readOnly} className="w-full"
          options={[{ value: "", label: t("ui.tpl.editor.footerNone") }, ...presets.map((preset) => ({ value: preset.ID, label: preset.Name }))]} />
      </div>
      {create && !readOnly && <Button type="button" variant="outline" onClick={() => setCreating((open) => !open)}>{t("ui.tpl.editor.footerCreate")}</Button>}
    </div>
    {creating && create && !readOnly && <div className="mt-4 space-y-3 border-t border-(--ib-line) pt-4">
      <label className="block text-sm font-medium text-(--ib-ink)">{t("ui.tpl.editor.footerName")}
        <Input value={name} onChange={(event) => setName(event.target.value)} className="mt-1" />
      </label>
      <BlockEditor value={blocks} onChange={setBlocks} variables={create.variables} presets={[]} onUploadImage={create.onUploadImage} imageURL={create.imageURL} />
      <div className="flex gap-2">
        <Button type="button" onClick={() => void save()} busy={saving} busyLabel={t("ui.tpl.editor.saving")} disabled={!name.trim() || blocks.length === 0}>{t("ui.tpl.editor.footerSave")}</Button>
        <Button type="button" variant="outline" onClick={() => setCreating(false)}>{t("ui.tpl.editor.cancel")}</Button>
      </div>
    </div>}
  </section>
}
