"use client"

import { EmailFooterEditor as SharedFooterEditor } from "@ui/templates/editor/EmailFooterEditor"
import type { BlockPreset, EmailBodyBlock } from "@ui/templates/editor/emailBlocks"
import type { VariableDef } from "@ui/templates/editor/variableUtils"
import { useT } from "@/i18n/useT"
import { errorOr } from "@/i18n/apiError"
import { toast } from "@/components/ui/toast"
import { platformImages } from "./platformImages"

type Props = {
  presetId: string
  presets: BlockPreset[]
  variables: VariableDef[]
  readOnly: boolean
  onSelect: (id: string) => void
  onCreate: (name: string, blocks: EmailBodyBlock[]) => Promise<void>
}

/** The shared footer editor; the platform can also create a footer. */
export function EmailFooterEditor({ onCreate, variables, ...props }: Props) {
  const t = useT()
  return <SharedFooterEditor {...props} create={{ variables, ...platformImages, onCreate: async (name, blocks) => {
    try {
      await onCreate(name, blocks)
      toast.success(t("admin.notif.editor.footerCreated"))
    } catch (err) {
      toast.error(errorOr(err, t("admin.notif.tpl.saveError")))
      throw err
    }
  } }} />
}
