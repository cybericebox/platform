"use client"

import { useEffect, useRef, useState } from "react"
import { useT } from "@host/i18n/useT"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import { EmptyState } from "@host/components/ui/empty-state"
import { EmailHtmlFrame } from "./EmailHtmlFrame"

export type EmailRender = { Subject: string; Preheader: string; HTML: string }

export type EmailPreviewProps = {
  /** Asks the backend to render the draft. Null: there is nothing to render. */
  load: ((signal: AbortSignal) => Promise<EmailRender>) | null
  /** Changes when the draft does. */
  loadKey: string
  /** Why there is nothing to render, shown where the letter will be. */
  invalidMessage?: string
  /** The panel around it is the frame: no frame of its own, the letter takes all the height. */
  fill?: boolean
  document?: (html: string) => string
}

/** Delay between the last draft change and the backend preview request. */
const PREVIEW_DEBOUNCE_MS = 300

/**
 * The draft exactly as the backend would send it. The request goes 300 ms after the last change; a superseded one is
 * aborted. The last good render stays while a new one loads or after it fails; a 400 (a half-typed `{{.us`) shows the
 * backend's reason inline, anything else the load error.
 */
export function EmailPreview({ load, loadKey, invalidMessage, fill, document }: EmailPreviewProps) {
  const t = useT()
  const [result, setResult] = useState<EmailRender | null>(null)
  const [error, setError] = useState<{ reason?: string; cause?: unknown } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load })
  const enabled = !!load
  // With nothing to render the previous render and error are dropped (adjusted during render, not in the effect).
  if (!enabled && (result || error)) {
    setResult(null)
    setError(null)
  }

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      loadRef.current?.(controller.signal).then(
        (next) => {
          if (controller.signal.aborted) return
          setResult(next)
          setError(null)
        },
        (err: unknown) => {
          if (controller.signal.aborted) return
          setError(err instanceof Error && (err as { status?: number }).status === 400 ? { reason: err.message } : { cause: err })
        },
      )
    }, PREVIEW_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [enabled, loadKey, reloadKey])

  return (
    <div className={`min-w-0 max-w-full overflow-hidden ${fill ? "flex min-h-0 flex-1 flex-col" : "rounded-md border border-(--ib-line) bg-(--ib-surface)"}`}>
      <div className="shrink-0 space-y-2 border-b border-(--ib-line) px-4 py-3 text-sm">
        <div><span className="text-(--ib-dim)">{t("ui.tpl.preview.subject")}: </span><span className="font-medium text-(--ib-ink)">{result?.Subject || "—"}</span></div>
        <div className="text-xs"><span className="text-(--ib-dim)">{t("ui.tpl.preview.preheader")}: </span><span className="text-(--ib-ink)">{result?.Preheader || "—"}</span></div>
      </div>
      {error?.reason && <p role="alert" className="border-b border-(--ib-line) px-4 py-2 text-xs text-(--ib-danger)">{error.reason}</p>}
      {error && !error.reason && <div className="border-b border-(--ib-line)"><LoadError message={t("ui.tpl.preview.error")} error={error.cause} compact onRetry={() => setReloadKey((key) => key + 1)} /></div>}
      <EmailHtmlFrame fill={fill} document={document} html={!enabled && invalidMessage ? undefined : result?.HTML ?? ""}
        overlay={enabled && !result && !error ? <LoadingArea label={t("ui.tpl.preview.loading")} compact /> : undefined}>
        {invalidMessage && <EmptyState picture="list" message={invalidMessage} />}
      </EmailHtmlFrame>
    </div>
  )
}
