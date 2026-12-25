"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState, type ReactNode } from "react"
import { Check, Copy } from "lucide-react"
import { cn } from "@/utils/cn"
import { Spinner } from "@/components/ui/spinner"
import { copyLoadedText } from "./clipboard"

/**
 * A copy button: copies `text`, then shows “Copied” for two seconds (or “Could not copy”). A text that has to be loaded
 * first is given as a function; while it loads the button shows the crest and `busyLabel`.
 * The labels share one grid cell, so the button keeps its width.
 */
export function CopyButton({ text, label, busyLabel, icon, ariaLabel, className }: { text: string | (() => Promise<string>); label: string; busyLabel?: string; icon?: ReactNode; ariaLabel?: string; className?: string }) {
  const t = useT()
  const [feedback, setFeedback] = useState<"idle" | "copied" | "error">("idle")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (feedback === "idle") return
    const timer = window.setTimeout(() => setFeedback("idle"), 2000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function copy() {
    setFeedback("idle")
    try {
      if (typeof text === "string") await navigator.clipboard.writeText(text)
      else {
        setBusy(true)
        await copyLoadedText(text)
      }
      setFeedback("copied")
    } catch {
      setFeedback("error")
    } finally {
      setBusy(false)
    }
  }

  const status = feedback === "copied" ? t("exercises.guide.copied") : feedback === "error" ? t("exercises.guide.copyFailed") : ""
  const now = busy ? busyLabel ?? label : status
  return <>
    <button type="button" className={cn("g-copy", feedback === "copied" && "is-copied", className)} aria-label={now || ariaLabel} aria-busy={busy || undefined} disabled={busy} onClick={() => void copy()}>
      {busy ? <span aria-hidden="true" className="inline-flex size-4 items-center justify-center"><Spinner size="sm" /></span> : feedback === "copied" ? <Check aria-hidden="true" /> : icon ?? <Copy aria-hidden="true" />}
      <span className="g-copy__labels">
        <span aria-hidden={now !== ""} className={now ? "invisible" : undefined}>{label}</span>
        {busyLabel && !busy && <span aria-hidden="true" className="invisible">{busyLabel}</span>}
        {now && <span className="g-copy__now">{now}</span>}
      </span>
    </button>
    <span role="status" aria-live="polite" className="sr-only">{status}</span>
  </>
}
