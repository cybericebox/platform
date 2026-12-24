"use client"

import { TriangleAlert } from "lucide-react"
import { useT } from "@/i18n/useT"
import { failure } from "@/lib/assistant/failure"

/** What went wrong, beside the place it happened at; the conversation stays. */
export function FailureNote({ text }: { text: string }) {
  const t = useT()
  const { key, detail } = failure(text)
  return <div role="alert" className="flex items-start gap-2 rounded-md bg-[var(--ib-danger-bg)] px-3 py-2 text-sm text-[var(--ib-danger)]">
    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <span className="min-w-0"><span className="block">{t(key)}</span>{detail && <span className="mt-1 block break-words font-mono text-xs">{detail}</span>}</span>
  </div>
}
