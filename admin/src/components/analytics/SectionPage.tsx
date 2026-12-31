"use client"

import { useT } from "@/i18n/useT"
import { Suspense, useCallback, useMemo, useState, type ReactNode } from "react"
import { ErrorPage } from "@/components/ErrorPage"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { LiveSign } from "@ui/live/LiveSign"
import { PeriodFilter } from "./PeriodFilter"
import { SectionContext, type SectionContextValue } from "./sectionContext"
import { usePlatformPeriod, type PlatformPeriod } from "./usePlatformPeriod"

type Props = {
  title: string
  /** Show the period presets (default true). */
  showPeriod?: boolean
  /** Extra controls next to the period filter (e.g. a CSV button). */
  actions?: ReactNode
  /** Content, or a function of the period. Resources inside read the period from the shell themselves. */
  children: ReactNode | ((period: PlatformPeriod) => ReactNode)
}

function Inner({ title, showPeriod = true, actions, children }: Props) {
  const t = useT()
  const period = usePlatformPeriod()
  // When the numbers on screen were last confirmed fresh, and whether the last quiet refresh failed.
  const [live, setLive] = useState({ updatedAt: 0, offline: false })
  const [forbidden, setForbidden] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const reportUpdated = useCallback((updatedAt: number) => setLive({ updatedAt, offline: false }), [])
  const reportFailed = useCallback(() => setLive((now) => ({ ...now, offline: true })), [])
  const value = useMemo<SectionContextValue>(() => ({ period, reportUpdated, reportFailed, reportForbidden: setForbidden }), [period, reportUpdated, reportFailed])
  return <SectionContext.Provider value={value}>
    <div className="space-y-6">
      {/* One line on every analytics page: the period, the comparison and, at the right, the live sign. */}
      <PageHeader title={title} actions={actions} filters={<div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
        {showPeriod && <PeriodFilter period={period} />}
        <span className="ml-auto inline-flex"><LiveSign updatedAt={live.updatedAt} offline={live.offline} /></span>
      </div>} />
      {forbidden
        ? <ErrorPage mode="block" status={403} title={t("admin.platformAnalytics.forbidden")} text={t("error.page.body")} onRetry={() => { setForbidden(false); setAttempt((n) => n + 1) }} />
        : <div key={attempt}>{typeof children === "function" ? children(period) : children}</div>}
    </div>
  </SectionContext.Provider>
}

/**
 * Shell of every platform analytics page: title, period presets (?period=), the live
 * sign, then the content. It owns the Suspense boundary that
 * useSearchParams needs. A 403 from any useAnalyticsResource inside replaces the
 * content with the admin error screen.
 */
export function SectionPage(props: Props) {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="min-h-64" label={t("admin.loading")} />}><Inner {...props} /></Suspense>
}
