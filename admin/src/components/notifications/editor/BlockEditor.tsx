"use client"

import { BlockEditor as SharedBlockEditor, type BlockEditorProps as SharedProps } from "@ui/templates/editor/BlockEditor"
import { useT } from "@/i18n/useT"
import { errorOr } from "@/i18n/apiError"
import { toast } from "@/components/ui/toast"
import { platformImages } from "./platformImages"

export type BlockEditorProps = Omit<SharedProps, "onUploadImage" | "imageURL" | "onSavePreset"> & {
  /** Saving selected blocks as a shared block: the platform creates them. */
  onSavePreset?: SharedProps["onSavePreset"]
}

/** The shared block editor with the platform's images and shared blocks. */
export function BlockEditor({ onSavePreset, ...props }: BlockEditorProps) {
  const t = useT()
  const save = onSavePreset && (async (...args: Parameters<NonNullable<SharedProps["onSavePreset"]>>) => {
    try {
      await onSavePreset(...args)
    } catch (err) {
      toast.error(errorOr(err, t("admin.notif.tpl.saveError")))
      throw err
    }
  })
  return <SharedBlockEditor {...props} {...platformImages} onSavePreset={save} />
}

export default BlockEditor
