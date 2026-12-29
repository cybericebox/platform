"use client"

import { useT } from "@host/i18n/useT"
import { useEffect } from "react"
import { Lock, TriangleAlert } from "lucide-react"

import { NoAccessPicture } from "@ui/state-pictures/StatePicture"
import { errorCode, loadErrorBox, LoadErrorBlock } from "./load-error-block"
import { Button } from "@host/components/ui/button"
import { t } from "@host/i18n/t"
import { idOrigin } from "@host/lib/origins"
import { openSecurity, SECOND_FACTOR_NEEDED } from "@host/lib/secondFactorNeeded"
import { onServiceRestored } from "@host/lib/serviceStatus"

export { errorCode }

/**
 * The only load-error state inside a page or block: the torn-page picture at block
 * scale (the warning mark when compact), a title (the context message), one line of help and “Try again” (compact too). Same
 * size and centering as EmptyState / LoadingArea, so loading → error never jumps. The
 * error code shows when `error` carries one. A dead route uses the full error page instead.
 */
export function LoadError({ message = t("error.load.title"), help, onRetry, error, compact = false, className, actions, details, retryRef, selfRestores = false }: {
  message?: string
  /** The help line, when the general «check the connection» one does not fit the failure. */
  help?: string | null
  onRetry?: () => void
  /** Optional logical focus destination when a dialog removes its opener. */
  retryRef?: React.Ref<HTMLButtonElement>
  error?: unknown
  compact?: boolean
  className?: string
  /** Extra buttons next to “Try again” (a way around the failure). */
  actions?: React.ReactNode
  /** What exactly failed, under the title (e.g. the images a deploy could not pull). */
  details?: React.ReactNode
  /** The block reads again by itself after an outage (a table): the button is then only the person's. */
  selfRestores?: boolean
}) {
  const t = useT()
  const code = errorCode(error)
  // A block that failed during an outage reads again when the service is back; the rest of the page is left alone.
  useEffect(() => (onRetry && !selfRestores ? onServiceRestored((wasDown) => { if (wasDown) onRetry() }) : undefined), [onRetry, selfRestores])
  const box = loadErrorBox(compact, className)
  // Not a failure: the block opens once the account has a second factor, so there is nothing to try again.
  if (code === SECOND_FACTOR_NEEDED) {
    return (
      <div data-load-error role="alert" className={box}>
        <TriangleAlert size={compact ? 20 : 24} className="text-destructive" aria-hidden />
        <p className="text-sm font-medium text-foreground">{t("stepUp.factor.title")}</p>
        <Button ref={retryRef} variant="outline" onClick={() => openSecurity(idOrigin)}>{t("stepUp.factor.open")}</Button>
      </div>
    )
  }
  // A refusal is not a failure of the connection, and trying again gives the same answer.
  if (error && typeof error === "object" && "status" in error && error.status === 403) {
    return (
      <div data-no-access role="status" className={box}>
        {compact ? <Lock size={20} className="text-muted-foreground" aria-hidden /> : <NoAccessPicture />}
        <p className="text-sm font-medium text-foreground">{t("ui.noAccess.title")}</p>
        {!compact && <p className="max-w-sm text-sm text-muted-foreground">{t("ui.noAccess.body")}</p>}
      </div>
    )
  }
  return <LoadErrorBlock message={message} help={help || t("error.load.body")} onRetry={onRetry} error={error} compact={compact} className={className} actions={actions} details={details} retryRef={retryRef} />
}
