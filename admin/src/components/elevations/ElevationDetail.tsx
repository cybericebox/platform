"use client"

import { SelectMenu } from "@ui/controls/select-menu"
import { useT } from "@/i18n/useT"
import { cacheGeneration, recall, remember } from "@/lib/pageCache"
import { useEffect, useState } from "react"
import { decideElevation, ELEVATION_WRITE_PERM, getElevation, getResourcePresets, listAuthorElevations, type ElevationRequest, type ResourcePreset } from "@/api/elevations"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/empty-state"
import { Card } from "@/components/ui/card"
import { PageHeader } from "@/components/ui/page-header"
import { TableWrap, Th } from "@ui/table/DsTable"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { NotFoundBlock } from "@/components/ErrorPage"
import { Textarea } from "@ui/controls/textarea"
import { toast } from "@/components/ui/toast"
import { ApiError } from "@/api/client"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { formatDateTime } from "@/lib/locale"
import { formatBytes, formatCpu } from "@/lib/infrastructureMonitoring"
import { useRole } from "@/lib/useRole"
import { StatusBadge } from "@/components/requests/StatusBadge"

type Decision = "approve" | "reject"
type Device = ElevationRequest["Requested"][number]
const PRESET_IDS = ["nano", "micro", "small", "standard", "medium", "large", "xlarge", "max"]

/** Presets a device may be approved with: the requested block or any smaller offered one. */
function allowedPresets(device: Device, presets: ResourcePreset[]) {
  return presets.filter((preset) => preset.Blocks <= device.Blocks)
}

function presetName(blocks: number, presets: ResourcePreset[]): string {
  const preset = presets.find((item) => item.Blocks === blocks)
  return preset && PRESET_IDS.includes(preset.ID) ? t(`admin.res.preset.${preset.ID}`) : t("admin.elevations.blocksCount", { count: blocks })
}

function sizeText(device: { CPUMillicores: number; MemoryBytes: number }) {
  return `${formatCpu(device.CPUMillicores)} · ${formatBytes(device.MemoryBytes)}`
}

const HISTORY_SHOWN = 5

/** The cluster's free room beside what this request asks: the deciding person sees whether it fits. */
function CapacityCard({ capacity }: { capacity: NonNullable<ElevationRequest["Capacity"]> }) {
  const t = useT()
  const cpu = (millicores: number) => formatCpu(millicores)
  const memory = (bytes: number) => formatBytes(bytes)
  return <Card className="space-y-3 p-4" data-testid="elevation-capacity">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-foreground">{t("admin.elevations.capacity.title")}</h2>
      <Badge tone={capacity.Fits ? "ok" : "danger"}>{t(capacity.Fits ? "admin.elevations.capacity.fits" : "admin.elevations.capacity.noFit")}</Badge>
    </div>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4">
      <Fact label={t("admin.elevations.capacity.askedCpu")}>{cpu(capacity.AskedCPUMillicores)}</Fact>
      <Fact label={t("admin.elevations.capacity.freeCpu")}>{capacity.CPUUnlimited ? t("admin.elevations.capacity.unlimited") : cpu(capacity.FreeCPUMillicores)}</Fact>
      <Fact label={t("admin.elevations.capacity.askedMemory")}>{memory(capacity.AskedMemoryBytes)}</Fact>
      <Fact label={t("admin.elevations.capacity.freeMemory")}>{capacity.MemoryUnlimited ? t("admin.elevations.capacity.unlimited") : memory(capacity.FreeMemoryBytes)}</Fact>
    </dl>
  </Card>
}

/** The author's other requests, newest first: how often they ask and how it went. */
function AuthorHistory({ authorId, currentId, authorName }: { authorId: string; currentId: string; authorName: string }) {
  const t = useT()
  const [state, setState] = useState<{ key: string; items?: ElevationRequest[]; error?: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const key = `${authorId}|${attempt}`
  useEffect(() => {
    if (!authorId) return
    let active = true
    listAuthorElevations(authorId)
      .then((items) => { if (active) setState({ key, items }) })
      .catch((error) => { if (active) setState({ key, error }) })
    return () => { active = false }
  }, [authorId, key])
  if (!authorId) return null
  const ready = state?.key === key ? state : null
  const items = (ready?.items ?? []).filter((entry) => entry.ID !== currentId).sort((a, b) => Date.parse(b.RequestedAt) - Date.parse(a.RequestedAt)).slice(0, HISTORY_SHOWN)
  return <Card className="space-y-3 p-4" data-testid="elevation-history">
    <h2 className="text-base font-semibold text-foreground">{t("admin.elevations.history.title", { name: authorName || "—" })}</h2>
    <div className="min-h-16">
      {!ready ? <LoadingArea compact label={t("admin.loading")} />
        : ready.error ? <LoadError message={t("admin.elevations.history.error")} error={ready.error} compact onRetry={() => setAttempt((n) => n + 1)} />
        : items.length === 0 ? <EmptyState picture="list" message={t("admin.elevations.history.none")} />
        : <ul className="divide-y divide-border">{items.map((entry) => <li key={entry.ID} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_9rem_8rem]">
          <Link href={`/laboratory/requests/detail?id=${encodeURIComponent(entry.ID)}`} className="min-w-0 truncate font-medium text-primary hover:underline">{entry.ExerciseName}</Link>
          <span className="text-muted-foreground">{formatDateTime(entry.RequestedAt)}</span><span className="justify-self-start max-sm:justify-self-end"><StatusBadge status={entry.Status} /></span>
        </li>)}</ul>}
    </div>
  </Card>
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm text-foreground">{children}</dd></div>
}

export function ElevationDetail({ id }: { id: string }) {
  const t = useT()
  const { can } = useRole()
  const canReview = can(ELEVATION_WRITE_PERM)
  const [state, setState] = useState<{ id: string; item: ElevationRequest | null; error: unknown }>({ id: "", item: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const [born] = useState(cacheGeneration)
  const [decision, setDecision] = useState<Decision | null>(null)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [edits, setEdits] = useState<Record<string, number>>({})
  const [presets, setPresets] = useState<ResourcePreset[]>([])

  useEffect(() => {
    if (!id) return
    let cancelled = false
    getElevation(id)
      .then((item) => { if (!cancelled) { remember(`elevation:${id}`, item, born); setState({ id, item, error: null }) } })
      .catch((cause) => { if (!cancelled) setState({ id, item: null, error: cause }) })
    return () => { cancelled = true }
  }, [id, attempt, born])

  useEffect(() => {
    if (!canReview) return
    let cancelled = false
    getResourcePresets().then((list) => { if (!cancelled) setPresets(list) }).catch(() => {})
    return () => { cancelled = true }
  }, [canReview])

  // A request opened before shows at once while the same read runs quietly behind.
  const kept = state.id === id ? undefined : recall<ElevationRequest>(`elevation:${id}`)
  const settled = state.id === id || !!kept
  const item = state.id === id ? state.item : kept ?? null
  const retry = () => { setState({ id: "", item: null, error: null }); setAttempt((value) => value + 1) }

  if (!id || (settled && state.error instanceof ApiError && state.error.status === 404)) return <NotFoundBlock title={t("admin.elevations.notFound")} />
  const crumbs = (label: string) => [{ label: t("admin.nav.elevations"), href: "/laboratory/requests" }, { label }]
  if (!settled) return <div className="flex h-full flex-col gap-5"><PageHeader title={t("admin.nav.elevations")} crumbs={crumbs(t("admin.loading"))} /><LoadingArea className="flex-1" label={t("admin.loading")} /></div>
  if (!item) return <div className="flex h-full flex-col gap-5"><PageHeader title={t("admin.nav.elevations")} crumbs={crumbs(t("admin.nav.elevations"))} /><LoadError message={t("admin.elevations.error.load")} error={state.error} onRetry={retry} className="flex-1" /></div>

  const pending = item.Status === "pending"

  const editing = pending && canReview
  const approvedBlocks = (device: Device) => edits[device.DeviceID] ?? device.Blocks
  const reduced = item.Requested.some((device) => approvedBlocks(device) !== device.Blocks)
  const setEdit = (device: Device, blocks: number) => setEdits((current) => ({ ...current, [device.DeviceID]: blocks }))

  function open(next: Decision) { setNote(""); setError(""); setDecision(next) }

  async function confirm() {
    if (!decision || !item) return
    setBusy(true)
    setError("")
    try {
      const saved = await decideElevation(item.ID, {
        Approve: decision === "approve", Note: note.trim(),
        // Blocks go out only when something was lowered; otherwise the request is approved as it is.
        ...(decision === "approve" && reduced ? { Devices: item.Requested.map((device) => ({ DeviceID: device.DeviceID, Blocks: approvedBlocks(device) })) } : {}),
      })
      remember(`elevation:${id}`, saved, born)
      setState({ id, item: saved, error: null })
      setDecision(null)
      toast.success(t(`admin.elevations.${decision}.done`))
    } catch (cause) {
      setError(localizedError(cause))
    } finally {
      setBusy(false)
    }
  }

  return <div className="flex min-h-full flex-col gap-5">
    <PageHeader title={item.ExerciseName} crumbs={crumbs(item.ExerciseName)} sub={<StatusBadge status={item.Status} />}
      actions={pending && canReview ? <>
        <Button type="button" variant="outline" onClick={() => open("reject")}>{t("admin.elevations.reject.action")}</Button>
        <Button type="button" onClick={() => open("approve")}>{t("admin.elevations.approve.action")}</Button>
      </> : undefined} />
    {pending && !canReview && <p role="status" className="text-sm text-muted-foreground">{t("admin.elevations.noReview")}</p>}

    <Card className="space-y-4 p-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4">
        <Fact label={t("admin.elevations.fact.author")}>{item.RequestedByName || "—"}</Fact>
        <Fact label={t("admin.elevations.fact.requested")}>{formatDateTime(item.RequestedAt)}</Fact>
        {!pending && <Fact label={t("admin.elevations.fact.reviewer")}>{item.DecidedByName || "—"}</Fact>}
        {!pending && <Fact label={t("admin.elevations.fact.reviewed")}>{formatDateTime(item.DecidedAt)}</Fact>}
      </dl>
      <div><p className="text-xs text-muted-foreground">{t("admin.elevations.reason")}</p><p data-testid="elevation-reason" className="whitespace-pre-wrap break-words text-sm text-foreground">{item.Reason || "—"}</p></div>
      {item.DecisionNote && <div><p className="text-xs text-muted-foreground">{t("admin.elevations.note")}</p><p className="whitespace-pre-wrap break-words text-sm text-foreground">{item.DecisionNote}</p></div>}
    </Card>

    {pending && item.Capacity && <CapacityCard capacity={item.Capacity} />}

    <Card className="overflow-hidden">
      <TableWrap label={t("admin.elevations.table")} rows={Math.max(2, item.Requested.length)} className="rounded-none border-0">
        <table data-testid="elevation-devices" aria-label={t("admin.elevations.table")} className="ib-table ib-table--cards">
          <thead><tr>
            <Th>{t("admin.elevations.col.device")}</Th>
            <Th>{t("admin.elevations.col.requested")}</Th>
            <Th>{t("admin.elevations.col.cpu")}</Th>
            <Th>{t("admin.elevations.col.memory")}</Th>
            {editing && <Th>{t("admin.elevations.col.approved")}</Th>}
          </tr></thead>
          <tbody>
            {item.Requested.map((device) => {
              const name = device.Name || device.DeviceID
              const options = allowedPresets(device, presets)
              return <tr key={device.DeviceID}>
                <td className="ib-table__primary font-medium">{name}</td>
                <td data-label={t("admin.elevations.col.requested")}>{presetName(device.Blocks, presets)}</td>
                <td data-label={t("admin.elevations.col.cpu")}>{formatCpu(device.CPUMillicores)}</td>
                <td data-label={t("admin.elevations.col.memory")}>{formatBytes(device.MemoryBytes)}</td>
                {editing && <td data-label={t("admin.elevations.col.approved")}>
                  {options.some((preset) => preset.Blocks === device.Blocks)
                    ? <SelectMenu value={String(approvedBlocks(device))} onChange={(blocks) => setEdit(device, Number(blocks))}
                        ariaLabel={t("admin.elevations.edit.block", { name })} className="min-w-56"
                        options={options.map((preset) => ({ value: String(preset.Blocks), label: `${presetName(preset.Blocks, presets)} · ${sizeText(preset)}` }))} />
                    : <span className="text-xs text-muted-foreground">{presetName(device.Blocks, presets)}</span>}
                </td>}
              </tr>
            })}
          </tbody>
        </table>
      </TableWrap>
      {editing && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground" data-testid="elevation-edit-hint">{t("admin.elevations.edit.hint")}</p>}
      {item.Approved.length > 0 && <p data-testid="elevation-approved" className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
        {t("admin.elevations.approvedLine", { values: item.Approved.map((device) => t("admin.elevations.approvedItem", { name: device.Name || device.DeviceID, preset: presetName(device.Blocks, presets), size: sizeText(device) })).join("; ") })}
      </p>}
    </Card>

    <AuthorHistory authorId={item.RequestedBy} currentId={item.ID} authorName={item.RequestedByName} />

    <ConfirmDialog open={decision !== null} busy={busy} busyLabel={t(decision === "reject" ? "busy.rejecting" : "busy.approving")} error={error} tone={decision === "reject" ? "danger" : "default"}
      onCancel={() => setDecision(null)}
      title={decision ? t(`admin.elevations.${decision}.title`, { name: item.ExerciseName }) : ""}
      description={decision ? t(`admin.elevations.${decision}.body`) : undefined}
      confirmLabel={decision ? t(`admin.elevations.${decision}.confirm`) : ""}
      onConfirm={() => void confirm()}>
      {decision === "approve" && reduced && <p data-testid="elevation-reduced" className="text-sm text-foreground">{t("admin.elevations.approve.reduced")}</p>}
      <div className="space-y-1">
        <label htmlFor="elevation-note" className="text-sm font-medium">{t("admin.elevations.noteLabel")}</label>
        <Textarea id="elevation-note" rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
      </div>
    </ConfirmDialog>
  </div>
}
