"use client"

import { useCallback, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, UserPlus } from "lucide-react"
import { PageMenu } from "@/components/ui/page-menu"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { errorTitle } from "@/components/errors/shared"
import { ATTENTION_HREF, getDashboardSummary, type DashboardSummary } from "@/api/dashboard"
import { LiveSign } from "@ui/live/LiveSign"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { usePolling } from "@/lib/usePolling"
import { formatNumber } from "@/lib/locale"
import { useRole } from "@/lib/useRole"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { useMayOpen } from "@/components/shell/useMayOpen"
import { EventsBlock } from "@/components/dashboard/EventsBlock"
import { PeriodNumbers } from "@/components/dashboard/PeriodNumbers"

export default function Page() {
  const t = useT()
  const { can } = useRole()
  const mayOpen = useMayOpen()
  const [summary, setSummary] = useCachedState<DashboardSummary | null>("dashboard", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [freshAt, setFreshAt] = useState(0)
  // A refresh runs in the background: the page keeps what it shows, only the first load shows the loader.
  const load = useCallback(async () => {
    try {
      setSummary(await getDashboardSummary())
      setError(null)
      setFreshAt(Date.now())
    } catch (cause) {
      setError({ cause })
    }
  }, [setSummary])
  const { refresh } = usePolling(load, true)

  const attention = summary?.Attention ?? []
  const canEvent = can("events.write")
  const canInvite = can("users.invite")
  const said = (item: (typeof attention)[number]) => t(`admin.dashboard.attention.${item.Kind}`, { count: formatNumber(item.Count) })

  return <div className="flex min-h-full flex-col gap-4">
    <PageHeader title={t("admin.dashboard.title")} actions={<>
      {/* A phone's bar holds one line: the time goes, the invitation moves under «⋯». */}
      <span className="inline-flex max-md:hidden"><LiveSign updatedAt={freshAt} offline={!!error} /></span>
      {canInvite && <Button asChild variant="outline" className="max-md:hidden"><Link href="/users?invite=1">{t("admin.dashboard.action.invite")}</Link></Button>}
      {canInvite && <span className="md:hidden"><PageMenu items={[{ label: t("admin.dashboard.action.invite"), icon: UserPlus, href: "/users?invite=1" }]} /></span>}
      {canEvent && <Button asChild><Link href="/events?new=1">{t("admin.dashboard.action.createEvent")}</Link></Button>}
    </>} />
    {!summary && !error ? <LoadingArea className="flex-1" label={t("admin.loading")} />
      : !summary ? <LoadError message={t("admin.dashboard.loadError")} error={error?.cause} onRetry={() => void refresh(true)} className="flex-1" />
      : <>
        {error && <LoadError message={t("admin.dashboard.partialError")} error={error.cause} compact onRetry={() => void refresh(true)} />}
        <AnalyticsBlock title={t("admin.dashboard.attention")}>
          {attention.length === 0 ? <EmptyState picture="list" message={t("admin.dashboard.attentionNone")} /> : <ul className="divide-y divide-border">{attention.map((item) => (
            <li key={item.Kind} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
              {mayOpen(ATTENTION_HREF[item.Kind])
                ? <Link href={ATTENTION_HREF[item.Kind]} className="inline-flex min-w-0 items-center gap-2 text-sm font-medium text-foreground hover:underline">{said(item)}<ArrowUpRight aria-hidden="true" className="h-4 w-4 opacity-60" /></Link>
                : <span className="min-w-0 text-sm font-medium text-foreground">{said(item)}</span>}
              {item.Items && item.Items.length > 0 && <span className="flex min-w-0 max-w-full flex-wrap gap-x-3 gap-y-1 text-sm [&>*]:min-w-0 [&>*]:break-words">{item.Items.map((entry) => {
                const label = [item.Kind === "open_errors" ? errorTitle(entry.Label) : entry.Label, entry.Same > 1 && `× ${entry.Same}`].filter(Boolean).join(" ")
                return mayOpen(entry.Href) ? <Link key={entry.Href + entry.Label} href={entry.Href} className="text-primary hover:underline">{label}</Link>
                  : <span key={entry.Href + entry.Label} className="text-muted-foreground">{label}</span>
              })}</span>}
            </li>
          ))}</ul>}
        </AnalyticsBlock>
        {summary.Events != null && <EventsBlock events={summary.Events} canCreate={canEvent} />}
      </>}
    {/* Not drawn and not asked for without the right. */}
    {summary && can("analytics.read") && <PeriodNumbers />}
  </div>
}
