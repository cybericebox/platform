"use client"

import { Button } from "@host/components/ui/button"
import { useT } from "@host/i18n/useT"

/**
 * «Скасувати» beside a «Зберегти» (root AGENTS.md, «Feedback»): fields that belong together, dates, access and texts
 * other people read are saved by the person, and what was typed can be given up. Shown only when something changed.
 */
export function CancelChanges({ dirty, onCancel, disabled = false }: { dirty: boolean; onCancel: () => void; disabled?: boolean }) {
  const t = useT()
  if (!dirty) return null
  return <Button type="button" variant="outline" disabled={disabled} onClick={onCancel}>{t("ui.cancel")}</Button>
}
