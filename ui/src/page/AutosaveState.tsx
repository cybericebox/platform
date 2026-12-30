"use client"

import { useT } from "@host/i18n/useT"
import type { AutosaveStatus } from "./useDraftAutosave"

/** The head of an editor whose draft saves itself. */
export function AutosaveState({ status, className }: { status: AutosaveStatus; className?: string }) {
  const t = useT()
  return <span className={className} role="status">{t(`ui.autosave.${status}`)}</span>
}
