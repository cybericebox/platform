"use client"

import type { ReactNode } from "react"
import { TriangleAlert } from "lucide-react"
import { useT } from "@/i18n/useT"
import { failure } from "@/lib/assistant/failure"

function Note({ alert, children }: { alert?: boolean; children: ReactNode }) {
  return <div role={alert ? "alert" : undefined} className="flex items-start gap-2 rounded-md bg-[var(--ib-danger-bg)] px-3 py-2 text-sm text-[var(--ib-danger)]">
    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <span className="min-w-0">{children}</span>
  </div>
}

/** What went wrong, beside the place it happened at; the conversation stays. */
export function FailureNote({ text }: { text: string }) {
  const t = useT()
  const { key, detail } = failure(text)
  return <Note alert><span className="block">{t(key)}</span>{detail && <span className="mt-1 block break-words font-mono text-xs">{detail}</span>}</Note>
}

/** The module could not be saved to the catalog. */
export interface SaveProblem {
  /** It was the change of an existing module. */
  editing: boolean
  /** Why, in the page's language; null when the platform does not say. */
  reason: string | null
}

export function SaveFailureNote({ problem, alert }: { problem: SaveProblem; alert?: boolean }) {
  const t = useT()
  return <Note alert={alert}><span className="block">{t(problem.editing ? "exercises.assistant.edit.saveFailed" : "exercises.assistant.saveFailed")}</span>{problem.reason && <span className="mt-1 block break-words">{problem.reason}</span>}</Note>
}
