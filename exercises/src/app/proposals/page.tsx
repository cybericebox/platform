"use client"

import { useT } from "@/i18n/useT"
import { Suspense, useEffect, useMemo, useState, useLayoutEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { listProposals, PROPOSAL_STATUSES as STATUSES, type Proposal } from "@/api/exercises/proposals"
import { useExerciseAccess } from "@/components/shell/AccessContext"
import { NoAccessScreen } from "@/components/shell/NoAccessScreen"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { Badge } from "@/components/ui/badge"
import { PageHeader } from "@/components/ui/page-header"
import type { FilterBag, FilterDef } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { ProposalView, statusClass, STATUS_TONE } from "./ProposalView"
import { ErrorPage } from "@/components/ErrorPage"
import { formatExerciseDateTime } from "@/lib/exerciseStatus"

const IDENTITY = "module"
const KEYS = [{ key: IDENTITY, width: 260 }, { key: "by", width: 160 }, { key: "version", width: 200 }, { key: "recipient", width: 130 }, { key: "status", width: 130 }, { key: "proposed", width: 150 }]
const time = (iso: string | null) => (iso ? Date.parse(iso) : 0)

/** The proposals are few and come whole: search, filters, sort and pages are done here. */
const SPEC: LocalSpec<Proposal> = {
  search: (item) => `${item.ExerciseName} ${item.ProposedByName}`,
  sort: { module: (item) => item.ExerciseName, by: (item) => item.ProposedByName, status: (item) => STATUSES.indexOf(item.Status), proposed: (item) => time(item.ProposedAt), decided: (item) => time(item.DecidedAt) },
  match: { status: (item, cond) => matchChoice([item.Status], cond) },
}
// The page opens on what waits for a decision.
const PENDING: FilterBag = { status: { op: "in", v: ["pending"] } }
// The rows and the filter counts ask together: they share the reads on their way, nothing is kept after them.
let reading: Promise<Proposal[]> | null = null
const readAll = () => reading ??= Promise.all(STATUSES.map((status) => listProposals(status))).then((lists) => lists.flat()).finally(() => { reading = null })

function Proposals() {
  const t = useT()
  const router = useRouter()
  const defs = useMemo<FilterDef[]>(() => [
    { key: "status", label: t("exercises.proposals.status"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: t(`exercises.proposals.status.${value}`) })) },
  ], [t])
  const list = useIndexList<Proposal>({
    table: "catalog.proposals", columns: KEYS, identity: IDENTITY, defs, defaultSort: { key: "proposed", dir: "desc" }, defaultBag: PENDING, rowId: (item) => item.ID,
    fetch: async (query) => localPage(await readAll(), query, SPEC),
  })
  // Set unless the address names its own filter.
  // Before the first paint: the chip is there with the page, not after it.
  useLayoutEffect(() => {
    if (!new URLSearchParams(window.location.search).has("f.status")) list.setBag(PENDING)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [])
  const date = (iso: string | null) => iso ? <time dateTime={iso}>{formatExerciseDateTime(iso)}</time> : "—"
  const version = (item: Proposal, number: string | number) => [number, item.VersionAt && formatExerciseDateTime(item.VersionAt)].filter(Boolean).join(" · ")
  const cells: Record<string, Omit<ColumnDef<Proposal>, "key" | "width">> = {
    module: { label: t("exercises.proposals.col.exercise"), sort: "module", cell: (item) => <Link href={proposalHref(item.ID)} className="ib-table__name block truncate hover:underline" data-overflow-tip={item.ExerciseName}>{item.ExerciseName}</Link> },
    by: { label: t("exercises.proposals.col.by"), sort: "by", cell: (item) => item.ProposedByName || "—" },
    version: { label: t("exercises.proposals.col.version"), cell: (item) => version(item, item.Version),
      // On a phone there is no column header: the number says what it counts.
      short: (item) => version(item, t("exercises.proposals.versionN", { version: item.Version })) },
    recipient: { label: t("exercises.proposals.col.recipient"), cell: () => t("exercises.sharing.allEvents") },
    status: { label: t("exercises.proposals.status"), sort: "status", cell: (item) => <Badge tone={STATUS_TONE[item.Status]} className={statusClass(item.Status)}>{t(`exercises.proposals.status.${item.Status}`)}</Badge> },
    proposed: { label: t("exercises.proposals.col.at"), sort: "proposed", firstDesc: true, dim: true, cell: (item) => date(item.ProposedAt) },
  }

  return <div className="ib-index">
    <PageHeader title={t("exercises.nav.proposals")} help={t("exercises.proposals.help")} onTitleLine="always" />
    <IndexTable<Proposal> bare list={list} columns={KEYS.map((column) => ({ ...column, ...cells[column.key] }))} identity={IDENTITY} title={t("exercises.nav.proposals")} rowId={(item) => item.ID} rowLabel={(item) => item.ExerciseName} onRowClick={(item) => router.push(proposalHref(item.ID))}
      defs={defs} facets={async (def, others) => localFacets(await readAll(), def, others, SPEC)}
      searchLabel={t("exercises.proposals.search")} emptyLabel={t("exercises.proposals.notFound")} emptyInitialLabel={t(list.bag.status ? "exercises.proposals.empty.pending" : "exercises.proposals.empty.all")} errorLabel={t("exercises.proposals.loadError")}
      actionsLabel={t("exercises.proposals.col.actions")}
      // Nothing waits: the words say what is empty, and the rest is one press away.
      emptyAction={list.filtered || !list.bag.status ? undefined : <Button type="button" variant="outline" onClick={() => list.setBag({})}>{t("exercises.proposals.showAll")}</Button>} />
  </div>
}

const proposalHref = (id: string) => `/proposals?id=${encodeURIComponent(id)}`

/** The page of the proposal named in the address: found among all of them. */
function OneProposal({ id, canDecide }: { id: string; canDecide: boolean }) {
  const t = useT()
  const router = useRouter()
  const [found, setFound] = useState<Proposal | null | "none">(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    readAll().then((all) => { if (live) setFound(all.find((item) => item.ID === id) ?? "none") }, (cause) => { if (live) setFailed(cause) })
    return () => { live = false }
  }, [id, attempt])
  if (failed) return <LoadError message={t("exercises.proposals.loadError")} error={failed} onRetry={() => { setFailed(null); setAttempt((n) => n + 1) }} />
  if (!found) return <LoadingArea className="h-full" label={t("admin.loading")} />
  if (found === "none") return <ErrorPage mode="block" status={404} title={t("exercises.proposals.notFound")} />
  return <ProposalView proposal={found} canDecide={canDecide} onDecided={() => { reading = null; router.push("/proposals") }} />
}

function Route({ canDecide }: { canDecide: boolean }) {
  const id = useSearchParams()?.get("id")
  return id ? <OneProposal key={id} id={id} canDecide={canDecide} /> : <Proposals />
}

export default function ProposalsPage() {
  const t = useT()
  const { access } = useExerciseAccess()
  if (!access?.IsAdmin) return <NoAccessScreen mode="block" title={t("exercises.proposals.forbidden")} />
  // The decisions need exercises.publish (POST proposals/:id/approve|reject): a read-only admin only reads the list.
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Route canDecide={access.CanPublish} /></Suspense>
}
