"use client"

import { useT } from "@/i18n/useT"
import { EMPTY_MAIL } from "@/components/analytics/emptyReports"
import { compareDelta } from "../overview/format"
import { useMemo, useState } from "react"
import { useUrlState } from "@/lib/useUrlState"
import { KpiTile, SectionPage, useAnalyticsResource } from "@/components/analytics"
import { formatNumber } from "@/lib/locale"
import { ChannelTableBlock } from "./ChannelTableBlock"
import { DailyBlock } from "./DailyBlock"
import { ErrorsBlock } from "./ErrorsBlock"
import { FunnelCards } from "./FunnelCards"
import { KeyTableBlock } from "./KeyTableBlock"
import { MailFiltersBar } from "./MailFiltersBar"
import { percent, transportLabel, typeLabel } from "./labels"
import type { MailData, MailFilters, MailOptions } from "./types"

const P = "admin.platformAnalytics.mail."
const list = (value: string) => value.split(",").filter(Boolean)
const NO_OPTIONS: MailOptions = { Transports: [], Types: [] }

function Body() {
  // The filters live in the address (?channel=&transport=&type=&tests=1), so a link carries them.
  const t = useT()
  const [url, setUrl] = useUrlState({ channel: "", transport: "", type: "", tests: "" })
  const filters = useMemo<MailFilters>(() => ({ channel: list(url.channel) as MailFilters["channel"], transport: list(url.transport), type: list(url.type), includeTests: url.tests === "1" }), [url.channel, url.transport, url.type, url.tests])
  const setFilters = (next: MailFilters) => setUrl({ channel: next.channel.join(), transport: next.transport.join(), type: next.type.join(), tests: next.includeTests ? "1" : "" })
  // The query and the CSV exports carry the same filters.
  const params = useMemo(() => ({ channel: filters.channel, transport: filters.transport, type: filters.type, includeTests: filters.includeTests ? "true" : undefined }), [filters])
  const { data, previous, loading, error, reload } = useAnalyticsResource<MailData>("mail", params, { defaults: EMPTY_MAIL })
  const res = { data, loading, error, reload }

  // The option lists come with the report; keep the last ones while a refetch is loading, so the selects do not blink.
  const [options, setOptions] = useState<MailOptions>(NO_OPTIONS)
  if (data && data.Options !== options) setOptions(data.Options)

  const failed = !loading && error !== undefined
  const tile = { loading, empty: failed || !data }
  return <div className="space-y-6">
    <MailFiltersBar filters={filters} options={options} onChange={setFilters} onReload={reload} busy={loading} />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile {...tile} label={t(P + "kpi.total")} hint={t(P + "kpi.totalHint")} value={data && formatNumber(data.Total)} delta={compareDelta(data?.Total, previous?.Total)}
        sub={data ? t(P + "kpi.totalSub", { sent: formatNumber(data.Sent) }) : undefined} />
      <KpiTile {...tile} label={t(P + "kpi.failed")} hint={t(P + "kpi.failedHint")} href="/notifications/journal" value={data && formatNumber(data.Failed)} delta={compareDelta(data?.Failed, previous?.Failed, true)} />
      <KpiTile {...tile} label={t(P + "kpi.rate")} hint={t(P + "kpi.rateHint")} value={data && percent(data.FailureRate, formatNumber)} delta={compareDelta(data?.FailureRate, previous?.FailureRate, true)} />
      <KpiTile {...tile} label={t(P + "kpi.fallbacks")} hint={t(P + "kpi.fallbacksHint")} value={data && formatNumber(data.Fallbacks)} delta={compareDelta(data?.Fallbacks, previous?.Fallbacks, true)} />
    </div>
    <FunnelCards funnels={data?.Funnels} loading={loading} failed={failed} />
    <DailyBlock res={res} params={params} />
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <ChannelTableBlock res={res} params={params} />
      <KeyTableBlock res={res} params={params} title={t(P + "byType.title")} hint={t(P + "byType.hint")} table="by_type" keyHeader={t(P + "col.type")} label={typeLabel} searchLabel={t(P + "byType.search")} rows={data?.ByType} />
    </div>
    {/* Transport and SMTP failure reasons exist for email only. */}
    {filters.channel.join() !== "in_app" && <>
      <KeyTableBlock res={res} params={params} title={t(P + "byTransport.title")} hint={t(P + "byTransport.hint")} table="by_transport" keyHeader={t(P + "col.transport")} label={transportLabel} rows={data?.ByTransport} />
      <ErrorsBlock res={res} params={params} />
    </>}
  </div>
}

/** Platform analytics, "Notifications": delivery health of the email and in-app channels. No auto refresh, only a manual reload. */
export function NotificationsAnalytics() {
  const t = useT()
  return <SectionPage title={t("admin.platformAnalytics.mail.title")} subtitle={t("admin.platformAnalytics.mail.subtitle")}>
    <Body />
  </SectionPage>
}
