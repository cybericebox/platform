"use client"

import type { ReactNode } from "react"
import { useT } from "@/i18n/useT"
import { Button } from "@/components/ui/button"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"

/** The bottom row of a journal, which is read on instead of by pages: how much is shown, and the next part. Always there. */
export function MoreFooter({ shown, total, more, busy, refreshing, error, errorLabel, onMore, children }: {
  shown: number
  /** Known only when the server counts. */
  total?: number | null
  more: boolean
  busy: boolean
  refreshing?: boolean
  error?: unknown
  errorLabel: string
  onMore: () => void
  children?: ReactNode
}) {
  const t = useT()
  return <div className="grid min-h-8 grid-cols-[1fr_auto] items-center gap-3 text-sm text-muted-foreground sm:grid-cols-[1fr_auto_1fr]">
    <div className="flex items-center gap-3">
      <span>{total ? t("admin.table.shownOf", { shown, total }) : t("admin.table.shown", { shown })}</span>
      <span className="inline-flex w-5 justify-center">{refreshing && <Spinner size="sm" label={t("admin.table.updating")} />}</span>
    </div>
    {error ? <LoadError compact message={errorLabel} error={error} onRetry={onMore} className="min-h-0 w-auto py-0" />
      : <Button type="button" variant="outline" disabled={!more} busy={busy} busyLabel={t("busy.loading")} onClick={onMore}>{t(more ? "admin.table.showMore" : "admin.table.allShown")}</Button>}
    <div className="max-sm:hidden">{children}</div>
  </div>
}
