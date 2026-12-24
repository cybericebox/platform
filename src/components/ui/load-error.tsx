"use client"

import { useT } from "@/i18n/useT"
import { useEffect } from "react"
import { Lock, TriangleAlert } from "lucide-react"

import { LoadErrorPicture, NoAccessPicture } from "@/components/state-pictures/StatePicture"
import { Button } from "@/components/ui/button"
import { t } from "@/i18n/t"
import { idOrigin } from "@/lib/origins"
import { openSecurity, SECOND_FACTOR_NEEDED } from "@/lib/secondFactorNeeded"
import { onServiceRestored } from "@/lib/serviceStatus"
import { cn } from "@/utils/cn"

// Error code carried by an API error: the numeric Status.Code first, then the HTTP status.
export function errorCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined
  const { code, status } = error as { code?: unknown; status?: unknown }
  if (typeof code === "number") return code
  return typeof status === "number" && status > 0 ? status : undefined
}

/**
 * The only load-error state inside a page or block: the torn-page picture at block
 * scale (the warning mark when compact), a title (the context message), one line of help and "Try again". Same
 * size and centering as EmptyState / LoadingArea, so loading → error never jumps. The
 * error code shows when `error` carries one. A dead route uses ErrorPage instead.
 */
export function LoadError({ message = t("error.load.title"), onRetry, error, compact = false, className }: {
  message?: string
  onRetry?: () => void
  error?: unknown
  compact?: boolean
  className?: string
}) {
  const t = useT()
  const code = errorCode(error)
  // A block that failed during an outage reads again when the service is back; the rest of the page is left alone.
  useEffect(() => (onRetry ? onServiceRestored(onRetry) : undefined), [onRetry])
  const box = cn("flex w-full flex-col items-center justify-center px-4 text-center", compact ? "min-h-24 gap-2 py-4" : "min-h-40 gap-3 py-8", className)
  // Not a failure: the block opens once the account has a second factor, so there is nothing to try again.
  if (code === SECOND_FACTOR_NEEDED) {
    return (
      <div data-load-error role="alert" className={box}>
        <TriangleAlert size={compact ? 20 : 24} className="text-destructive" aria-hidden />
        <p className="text-sm font-medium text-foreground">{t("stepUp.factor.title")}</p>
        <Button variant="outline" size={compact ? "sm" : "default"} onClick={() => openSecurity(idOrigin)}>{t("stepUp.factor.open")}</Button>
      </div>
    )
  }
  // A refusal is not a failure of the connection, and trying again gives the same answer.
  if (error && typeof error === "object" && "status" in error && error.status === 403) {
    return (
      <div data-no-access role="status" className={box}>
        {compact ? <Lock size={20} className="text-muted-foreground" aria-hidden /> : <NoAccessPicture />}
        <p className="text-sm font-medium text-foreground">{t("admin.noAccess.title")}</p>
        {!compact && <p className="max-w-sm text-sm text-muted-foreground">{t("admin.noAccess.body")}</p>}
      </div>
    )
  }
  return (
    <div data-load-error role="alert" className={box}>
      {/* a narrow block keeps the small mark: the picture needs room */}
      {compact ? <TriangleAlert size={20} className="text-destructive" aria-hidden /> : <LoadErrorPicture small />}
      <p className="text-sm font-medium text-foreground">{message}</p>
      {!compact && <p className="max-w-sm text-sm text-muted-foreground">{t("error.load.body")}</p>}
      {code !== undefined && <p className="font-mono text-xs text-muted-foreground">{t("error.load.code", { code })}</p>}
      {onRetry && <Button variant="outline" size={compact ? "sm" : "default"} onClick={onRetry}>{t("error.load.retry")}</Button>}
    </div>
  )
}
