"use client"

import { useT } from "@/i18n/useT"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { EMPTY_CATALOG } from "@/components/analytics/emptyReports"
import { formatCount, formatDuration } from "@/components/analytics/events/format"
import { useAnalyticsResource } from "@/components/analytics"
import { Spinner } from "@/components/ui/spinner"
import { LoadError } from "@ui/controls/load-error"
import type { CatalogSummary as Summary } from "@/api/platformAnalyticsCatalog"

const P = "admin.platformAnalytics.tasks.summary"

/** What the catalogue holds now, who writes it and how the offers of tasks to all events go. */
export function CatalogSummary() {
  const t = useT()
  const { data, loading, error, reload, updatedAt } = useAnalyticsResource<Summary>("catalog", {}, { defaults: EMPTY_CATALOG })
  const { Modules: tasks, Authors: authors, Proposals: offers } = data ?? EMPTY_CATALOG
  const count = (key: string, value: number): [string, string] => [key, formatCount(value)]
  // How long the oldest offer had waited when the answer came.
  const oldest = offers.OldestWaitingSince && updatedAt ? (updatedAt - Date.parse(offers.OldestWaitingSince)) / 1000 : null
  const blocks: { key: string; rows: [string, string][] }[] = [
    { key: "now", rows: [count("published", tasks.Published), count("draft", tasks.Draft), count("archived", tasks.Archived), count("neverUsed", tasks.NeverUsed), count("total", tasks.Total)] },
    { key: "authors", rows: [count("active", authors.Active), count("publishing", authors.Publishing), count("versions", authors.VersionsPublished), count("firstPublished", authors.ModulesFirstPublished)] },
    { key: "offers", rows: [count("waiting", offers.Waiting), ["oldest", formatDuration(oldest === null ? null : Math.max(0, oldest))], count("accepted", offers.Accepted), count("returned", offers.Returned), count("declined", offers.Declined)] },
  ]
  return <div className="grid gap-4 lg:grid-cols-3">
    {blocks.map(({ key, rows }) => <AnalyticsBlock key={key} title={t(`${P}.${key}.title`)} hint={t(`${P}.${key}.hint`)}>
      {loading ? <div className="flex min-h-40 items-center justify-center"><Spinner size="md" label={t("admin.loading")} /></div>
        : error ? <LoadError compact className="min-h-40" message={t(`${P}.error`)} error={error} onRetry={reload} />
          : <dl className="divide-y divide-border text-sm">{rows.map(([row, value]) => <div key={row} className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className="text-muted-foreground">{t(`${P}.${key}.${row}`)}</dt>
            <dd className="whitespace-nowrap font-medium tabular-nums text-foreground">{value}</dd>
          </div>)}</dl>}
    </AnalyticsBlock>)}
  </div>
}
