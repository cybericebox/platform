"use client"

import type { ReactNode, Ref } from "react"
import { TriangleAlert } from "lucide-react"

import { LoadErrorPicture } from "@ui/state-pictures/StatePicture"
import { Button } from "@host/components/ui/button"
import { useT } from "@host/i18n/useT"
import { cn } from "@host/utils/cn"

// Error code carried by an API error: the numeric Status.Code first, then the HTTP status.
export function errorCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined
  const { code, status } = error as { code?: unknown; status?: unknown }
  if (typeof code === "number") return code
  return typeof status === "number" && status > 0 ? status : undefined
}

export const loadErrorBox = (compact: boolean, className?: string) =>
  cn("flex w-full flex-col items-center justify-center px-4 text-center", compact ? "min-h-24 gap-2 py-4" : "min-h-40 gap-3 py-8", className)

export type LoadErrorProps = {
  message?: string
  onRetry?: () => void
  error?: unknown
  compact?: boolean
  className?: string
}

/**
 * The look of a failed block, the same on every site: the torn-page picture (the warning mark when compact), a title,
 * the line of help, the error code and “Try again”. Same size and centering as the empty state.
 */
export function LoadErrorBlock({ message, help, onRetry, error, compact = false, className, actions, details, retryRef }: LoadErrorProps & {
  /** The line of help; null = none. */
  help?: string | null
  /** Optional logical focus destination when a dialog removes its opener. */
  retryRef?: Ref<HTMLButtonElement>
  /** Extra buttons next to “Try again” (a way around the failure). */
  actions?: ReactNode
  /** What exactly failed, under the title. */
  details?: ReactNode
}) {
  const t = useT()
  const code = errorCode(error)
  const line = help === undefined ? t("error.load.body") : help
  return (
    <div data-load-error role="alert" className={loadErrorBox(compact, className)}>
      {/* a narrow block keeps the small mark: the picture needs room */}
      {compact ? <TriangleAlert size={20} className="text-destructive" aria-hidden /> : <LoadErrorPicture small />}
      <p className="text-sm font-medium text-foreground">{message ?? t("error.load.title")}</p>
      {details}
      {line !== null && <p className={cn("max-w-sm text-muted-foreground", compact ? "text-xs" : "text-sm")}>{line}</p>}
      {code !== undefined && <p className="font-mono text-xs text-muted-foreground">{t("error.load.code", { code })}</p>}
      {(onRetry || actions) && <div className="flex flex-wrap items-center justify-center gap-2">
        {actions}
        {onRetry && <Button ref={retryRef} variant="outline" onClick={onRetry}>{t("error.load.retry")}</Button>}
      </div>}
    </div>
  )
}

/** A failed block with nothing special about it: a narrow one says no line of help. */
export function PlainLoadError(props: LoadErrorProps) {
  return <LoadErrorBlock {...props} help={props.compact ? null : undefined} />
}
