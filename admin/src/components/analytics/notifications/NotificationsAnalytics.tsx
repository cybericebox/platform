"use client"

import { useT } from "@/i18n/useT"
import { EMPTY_MAIL } from "@/components/analytics/emptyReports"
import { compareDelta } from "../overview/format"
import { KpiTile, SectionPage, useAnalyticsResource } from "@/components/analytics"
import { formatNumber } from "@/lib/locale"
import { ChannelTableBlock } from "./ChannelTableBlock"
import { DailyBlock } from "./DailyBlock"
import { ErrorsTable, TypeTable } from "./FilteredTables"
import { FunnelCards } from "./FunnelCards"
import { KeyTableBlock } from "./KeyTableBlock"
import { percent, transportLabel } from "./labels"
import type { MailData } from "./types"

const P = "admin.platformAnalytics.mail."
const NO_OPTIONS = { Transports: [], Types: [] }
// The head of the page, its tiles, chart and summaries count everything but test sends; a table filters only itself.
const params = {}

function Body() {
  const t = useT()
  const { data, previous, loading, error, reload } = useAnalyticsResource<MailData>("mail", params, { defaults: EMPTY_MAIL })
  const res = { data, loading, error, reload }
  const options = data?.Options ?? NO_OPTIONS
  const failed = !loading && error !== undefined
  const tile = { loading, empty: failed || !data }
  return <div className="space-y-6">
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <KpiTile {...tile} label={t(P + "kpi.total")} hint={t(P + "kpi.totalHint")} value={data && formatNumber(data.Total)} delta={compareDelta(data?.Total, previous?.Total)}
        sub={data ? t(P + "kpi.totalSub", { sent: formatNumber(data.Sent) }) : undefined} />
      <KpiTile {...tile} label={t(P + "kpi.failed")} hint={t(P + "kpi.failedHint")} href="/notifications/journal" value={data && formatNumber(data.Failed)} delta={compareDelta(data?.Failed, previous?.Failed, true)} />
      <KpiTile {...tile} label={t(P + "kpi.rate")} hint={t(P + "kpi.rateHint")} value={data && percent(data.FailureRate, formatNumber)} delta={compareDelta(data?.FailureRate, previous?.FailureRate, true)} />
      <KpiTile {...tile} label={t(P + "kpi.fallbacks")} hint={t(P + "kpi.fallbacksHint")} value={data && formatNumber(data.Fallbacks)} delta={compareDelta(data?.Fallbacks, previous?.Fallbacks, true)} />
    </div>
    <DailyBlock res={res} params={params} />
    {/* The main things first: totals, days, channels. The long lists come after. */}
    <ChannelTableBlock res={res} params={params} />
    <FunnelCards funnels={data?.Funnels} loading={loading} failed={failed} />
    <TypeTable options={options} />
    <KeyTableBlock res={res} params={params} title={t(P + "byTransport.title")} hint={t(P + "byTransport.hint")} table="by_transport" keyHeader={t(P + "col.transport")} label={transportLabel} rows={data?.ByTransport} />
    <ErrorsTable options={options} />
  </div>
}

/** Platform analytics, "Notifications": delivery health of the email and in-app channels. */
export function NotificationsAnalytics() {
  const t = useT()
  return <SectionPage title={t("admin.platformAnalytics.mail.title")}>
    <Body />
  </SectionPage>
}
