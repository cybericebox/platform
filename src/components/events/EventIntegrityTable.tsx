"use client"

import { useT } from "@/i18n/useT"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { Button } from "@/components/ui/button"
import { SearchInput } from "@/components/ui/search-input"
import { FilterBar } from "@/components/table/FilterBar"
import { ResetFilters } from "@/components/table/ResetFilters"
import { chosen, type FilterBag, type FilterDef } from "@/components/table/filters"
import { cn } from "@/utils/cn"
import { useEventSiteAddress } from "@/lib/eventSite"
import {
  defaultIntegrityFilters, getEventAnalyticsAccess, getEventIntegrity, integrityJournalPath, integrityKinds, isForbidden,
  type IntegrityFilters, type IntegrityItem, type IntegrityKind, type IntegrityReviewedFilter, type IntegritySignal,
} from "@/api/events/analytics"
import { formatClock, formatDateTime, kindLabel, kindReason, levelLabel, signalEvidence } from "./eventAnalyticsFormat"
import { REPORT_POLL_MS, useEventReport } from "./useEventReport"
import { useMemo, useState } from "react"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

const P = "admin.events.analytics.integrity"
const reviewedOptions: IntegrityReviewedFilter[] = ["no", "yes"]
const DEFAULT_BAG: FilterBag = { reviewed: { op: "in", v: [defaultIntegrityFilters.reviewed] } }
const BLOCK_HEIGHT = 320

function SignalChip({ signal }: { signal: IntegritySignal }) {
  const t = useT()
  const tone = signal.Kind === "cross_flag" ? "bg-destructive/10 text-destructive" : signal.Info ? "bg-secondary text-muted-foreground" : "bg-[var(--ib-warn-bg,hsl(var(--secondary)))] text-foreground"
  const label = signal.Info ? t(`${P}.infoKind`, { kind: kindLabel(signal.Kind) }) : kindLabel(signal.Kind)
  return <HoverTooltip text={kindReason(signal.Kind)} describe><span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", tone)}>{label}</span></HoverTooltip>
}

function SignalEvidence({ signal, item }: { signal: IntegritySignal; item: IntegrityItem }) {
  const t = useT()
  return <li className="space-y-1" data-signal={signal.Kind}>
    <div className="flex flex-wrap items-start gap-2"><SignalChip signal={signal} /><span className="min-w-0 text-sm text-foreground">{signalEvidence(signal, item.Level)}</span></div>
    {signal.Teams.length > 0 && signal.Kind !== "follows_solve" && signal.Kind !== "shared_wrong" && <p className="text-xs text-muted-foreground">{t(`${P}.teamsInvolved`, { teams: signal.Teams.map((team) => team.Name).join(", ") })}</p>}
    {signal.Answers.length > 0 && <ul className="space-y-1.5 pl-3">{signal.Answers.map((answer) => <li key={answer.Value} className="text-xs">
      <code className="break-all rounded bg-secondary px-1.5 py-0.5 font-mono text-foreground">{answer.Value}</code>
      <ol className="mt-1 space-y-0.5 text-muted-foreground">{answer.Order.map((entry, position) => <li key={`${entry.TeamID}-${entry.At}`}>{t(`${P}.answerOrder`, { n: position + 1, team: entry.TeamName, time: formatClock(entry.At) })}</li>)}</ol>
    </li>)}</ul>}
  </li>
}

// The attempts journal lives on the event site; only an assigned write moderator may open it.
function JournalLink({ tag, item }: { tag: string; item: IntegrityItem }) {
  const t = useT()
  const { address } = useEventSiteAddress(tag, integrityJournalPath(item))
  if (!address) return null
  return <Button asChild variant="outline" size="sm"><a href={address} target="_blank" rel="noopener noreferrer">{t(`${P}.openJournal`)}</a></Button>
}

/**
 * "Integrity" of one event, read-only: every flagged solve with all of its signals and
 * their evidence, so nobody needs the raw attempts. Hints for a person to review, never a
 * verdict. Only the platform `admin` role sees it; `admin_viewer` gets a 403 and the
 * no-access state.
 */
export function EventIntegrityTable({ eventID, tag, canOpenJournal }: { eventID: string; tag: string; canOpenJournal: boolean }) {
  const t = useT()
  const [bag, setBag] = useState<FilterBag>(DEFAULT_BAG)
  const [pinned, setPinned] = useState<string[]>([])
  const [search, setSearch] = useState("")
  const filters: IntegrityFilters = {
    signals: chosen(bag, "signal") as IntegrityKind[],
    // Both boxes are the same as none: everything.
    reviewed: (chosen(bag, "reviewed").length === 1 ? chosen(bag, "reviewed")[0] : "all") as IntegrityReviewedFilter,
  }
  const defs = useMemo<FilterDef[]>(() => [
    { key: "signal", label: t(`${P}.signalFilter`), type: "choice", ops: ["in"], options: integrityKinds.map((kind) => ({ value: kind, label: kindLabel(kind) })) },
    { key: "reviewed", label: t(`${P}.reviewedFilter`), type: "choice", ops: ["in"], options: reviewedOptions.map((value) => ({ value, label: t(`${P}.reviewedOption.${value}`) })) },
  ], [t])
  const access = useEventReport(() => getEventAnalyticsAccess(eventID), eventID, { pollMs: 0 })
  const allowed = access.data?.Sensitive === true
  const report = useEventReport(() => getEventIntegrity(eventID, filters), `${eventID}|${filters.signals.join()}|${filters.reviewed}`, { enabled: allowed, pollMs: REPORT_POLL_MS })
  const data = report.data
  const title = t(`${P}.title`)

  // The error of either request; a refusal is no error but "no access".
  const failure = access.failed ? access.error : report.failed && !data ? report.error : undefined
  const forbidden = isForbidden(failure) || (!!access.data && !allowed)
  const needle = search.trim().toLocaleLowerCase()
  const items = (data?.Items ?? []).filter((item) => `${item.TeamName} ${item.ChallengeName}`.toLocaleLowerCase().includes(needle))
    const columns: Column<IntegrityItem>[] = [
      { key: "team", header: t(`${P}.col.team`), cell: (item) => <span className="font-medium text-foreground">{item.TeamName}</span> },
      { key: "task", header: t(`${P}.col.task`), cell: (item) => <span className="flex flex-wrap items-center gap-2"><span className="font-medium text-foreground">{item.ChallengeName}</span><span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{levelLabel(item.Level)}</span></span> },
      { key: "time", header: t(`${P}.col.time`), className: "whitespace-nowrap", cell: (item) => item.Solved ? formatDateTime(item.At) : <span className="text-muted-foreground">{t(`${P}.unsolved`)}</span> },
      { key: "signals", header: t(`${P}.col.signals`), className: "min-w-[22rem] max-w-xl", cell: (item) => <ul className="space-y-2">{item.Signals.map((signal, index) => <SignalEvidence key={`${signal.Kind}-${index}`} signal={signal} item={item} />)}</ul> },
      { key: "review", header: t(`${P}.col.review`), cell: (item) => item.Review
        ? <div className="space-y-0.5 text-xs"><p className="font-medium text-foreground">{t(`${P}.reviewed`)}</p><p className="text-muted-foreground">{t(`${P}.reviewedBy`, { name: item.Review.ReviewedBy || t(`${P}.reviewerUnknown`), date: formatDateTime(item.Review.ReviewedAt) })}</p>{item.Review.Note && <p className="text-foreground">{t(`${P}.reviewNote`, { note: item.Review.Note })}</p>}</div>
        : <span className="text-xs text-muted-foreground">{t(`${P}.notReviewed`)}</span> },
    ]
    if (canOpenJournal) columns.push({ key: "journal", header: t(`${P}.openJournal`), cell: (item) => <JournalLink tag={tag} item={item} /> })
  const narrowed = needle !== "" || filters.signals.length > 0 || filters.reviewed !== defaultIntegrityFilters.reviewed
  const reset = () => { setBag(DEFAULT_BAG); setSearch("") }
  return <AnalyticsBlock title={title} hint={t(`${P}.notice`)}>
    <DataTable columns={columns} rows={forbidden ? [] : items} rowKey={(item) => item.TeamChallengeID} loading={!failure && !forbidden && (access.loading || report.loading)} error={forbidden ? undefined : failure} onRetry={access.failed ? access.retry : report.retry}
      errorMessage={t(`${P}.loadFailed`)} emptyMessage={t(forbidden ? `${P}.noAccess` : narrowed ? `${P}.emptyFiltered` : `${P}.empty`)} emptyPicture={narrowed && !forbidden ? "search" : "table"} onReset={narrowed && !forbidden ? reset : undefined}
      minHeight={BLOCK_HEIGHT} ariaLabel={t(`${P}.tableLabel`)}
      toolbar={forbidden ? undefined : <>
        <SearchInput value={search} onChange={setSearch} label={t(`${P}.search`)} />
        <FilterBar defs={defs} bag={bag} onChange={setBag} pinned={pinned} onPinned={setPinned} facets={async (def) => def.key === "signal" && data ? data.Counts : null} />
        <ResetFilters active={narrowed} onReset={reset} />
      </>}
      footer={<span className="text-sm text-muted-foreground">{data && data.Total > data.Items.length ? t(`${P}.truncated`, { shown: data.Items.length, total: data.Total }) : t("admin.table.totalCount", { total: forbidden ? 0 : items.length })}</span>} />
  </AnalyticsBlock>
}
