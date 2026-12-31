"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import type { ResourcesConfig } from "@/api/exercises/capabilities"
import { requestElevation, type Elevation } from "@/api/exercises/elevation"
import type { DeviceOutside, VersionResources } from "@/api/exercises/versions"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldHelp } from "@/components/ui/field-help"
import { Label } from "@/components/ui/label"
import { SelectMenu } from "@ui/controls/select-menu"
import { Textarea } from "@ui/controls/textarea"
import { elevationPresets, formatCPU, formatMemory, type Preset, resourcesFor } from "@/lib/deviceResources"
import { blockHint, presetOptionLabel } from "@/lib/presetLabels"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { formatExerciseDateTime } from "@/lib/exerciseStatus"
import { toast } from "@/components/ui/toast"

/** Backend limit of the elevation reason. */
export const ELEVATION_REASON_LIMIT = 1000

type IssueState = "approved" | "pending" | "rejected" | "needed" | "ceiling"

function issueState(issue: DeviceOutside, elevation: Elevation | null): IssueState {
  if (issue.AboveCeiling) return "ceiling"
  if (issue.Covered) return "approved"
  if (elevation && elevation.Requested.some((entry) => entry.DeviceID === issue.DeviceID)) {
    if (elevation.Status === "pending") return "pending"
    if (elevation.Status === "rejected") return "rejected"
  }
  return "needed"
}

const STATE_TONE: Record<IssueState, BadgeTone> = { approved: "ok", pending: "info", rejected: "warn", needed: "warn", ceiling: "warn" }

function range(min: number, max: number, format: (value: number) => string): string {
  return min === max ? format(max) : `${format(min)} – ${format(max)}`
}

function TotalsLine({ resources }: { resources: VersionResources }) {
  const t = useT()
  const { Min: min, Max: max } = resources
  const pair = (key: string, value: string) => <span key={key} className="whitespace-nowrap"><span className="text-muted-foreground">{t(`exercises.res.total.${key}`)}</span> <span className="font-medium">{value}</span></span>
  return <p data-resource-totals className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
    {pair("blocks", range(min.Blocks, max.Blocks, String))}
    {pair("cpu", range(min.CPUMillicores, max.CPUMillicores, formatCPU))}
    {pair("memory", range(min.MemoryBytes, max.MemoryBytes, formatMemory))}
    {pair("devices", range(min.Devices, max.Devices, String))}
  </p>
}

/**
 * The resources of the task as the server counts them (totals, a range over variants, the spread
 * warning), the devices outside the frame with the elevation state, and the publish block.
 */
export function ResourcesPanel({ exerciseId, resources, elevation, config, canRequest, canPublish, flush, onRequested, onPickBlock, isVm }: {
  exerciseId: string | null
  resources: VersionResources | null
  elevation: Elevation | null
  config: ResourcesConfig | null
  /** The author is editing: a request may be sent. */
  canRequest: boolean
  canPublish: boolean
  /** Saves the working copy first, so the request refers to what is on screen. */
  flush: () => Promise<boolean>
  onRequested: (elevation: Elevation) => void
  /** Sets the block of a device in the working copy (the elevation dialog picks a larger block per device). */
  onPickBlock?: (issue: DeviceOutside, presetId: string) => void
  /** A virtual machine asks for its blocks among its own sizes. */
  isVm?: (issue: DeviceOutside) => boolean
}) {
  const t = useT()
  const [dialog, setDialog] = useState(false)
  if (!resources) return null
  const issues = resources.Outside
  const open = issues.filter((issue) => !issue.Covered)
  const requestable = open.filter((issue) => ["needed", "rejected"].includes(issueState(issue, elevation)))
  const ceilingIssues = issues.filter((issue) => issue.AboveCeiling)

  return <section data-resources-panel aria-label={t("exercises.res.title")} className="mb-3 min-w-0 space-y-3 rounded-md border border-border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-1 text-sm font-semibold">
        {t("exercises.res.title")}
        {resources.Variants.length > 1 && <FieldHelp text={t("exercises.res.rangeNote", { count: resources.Variants.length })} />}
      </h3>
      {canRequest && requestable.length > 0 && !ceilingIssues.length && <Button type="button" variant="outline" disabled={!exerciseId} onClick={() => setDialog(true)}>
        {t("exercises.res.request")}
      </Button>}
    </div>
    <TotalsLine resources={resources} />
    {resources.VariantsDiffer && <p role="status" data-variants-differ className="text-xs text-[var(--ib-warn)]">{t("exercises.res.variantsDiffer", { percent: Math.round(resources.SpreadPercent) })}</p>}

    {issues.length > 0 && <ul data-frame-issues className="divide-y divide-border">
      {issues.map((issue) => {
        const state = issueState(issue, elevation)
        return <li key={`${issue.VariantID}:${issue.DeviceID}`} data-issue-state={state} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
          <span className="min-w-0 truncate">
            <span className="font-medium">{issue.Name || t("exercises.res.unnamed")}</span>{" "}
            <span className="text-muted-foreground">{blockHint(issue.Blocks, issue.CPUMillicores, issue.MemoryBytes)}</span>
          </span>
          <Badge tone={STATE_TONE[state]}>{t(`exercises.res.state.${state}`)}</Badge>
        </li>
      })}
    </ul>}
    {issues.length > 0 && <ElevationState elevation={elevation} />}
    {ceilingIssues.length > 0 && config && <p role="alert" data-ceiling className="text-xs text-[var(--ib-warn)]">
      {t("exercises.res.ceiling", { blocks: config.CeilingBlocks, cpu: formatCPU(config.Ceiling.CPUMillicores), memory: formatMemory(config.Ceiling.MemoryBytes) })}
    </p>}
    {open.length > 0 && canPublish && <p role="alert" data-publish-blocked className="text-xs text-[var(--ib-warn)]">
      {t("exercises.res.publishBlocked", { count: open.length })}
    </p>}

    {dialog && exerciseId && <ElevationDialog exerciseId={exerciseId} issues={requestable} config={config} onPickBlock={onPickBlock} isVm={isVm} flush={flush}
      onClose={() => setDialog(false)} onSent={(next) => { onRequested(next); setDialog(false) }} />}
  </section>
}

function ElevationState({ elevation }: { elevation: Elevation | null }) {
  // The unit and the approval-free frame are in the help of the device's resource select.
  const t = useT()
  if (!elevation) return null
  const when = (iso: string | null) => iso ? formatExerciseDateTime(iso) : ""
  return <div data-elevation-status={elevation.Status} className="space-y-1 text-xs">
    {elevation.Status === "pending" && <p>{t("exercises.res.pending", { date: when(elevation.RequestedAt) })}</p>}
    {elevation.Status === "rejected" && <p className="text-[var(--ib-warn)]">{t("exercises.res.rejected", { date: when(elevation.DecidedAt) })}{elevation.DecisionNote ? ` ${elevation.DecisionNote}` : ""}</p>}
    {elevation.Status === "approved" && elevation.Approved.length > 0 && <div data-approved>
      <p>{t("exercises.res.approved")}</p>
      <ul className="text-muted-foreground">
        {elevation.Approved.map((entry) => <li key={entry.DeviceID}>{t("exercises.res.approvedLine", { name: entry.Name || entry.DeviceID, hint: blockHint(entry.Blocks, entry.CPUMillicores, entry.MemoryBytes) })}</li>)}
      </ul>
      <p className="text-muted-foreground">{t("exercises.res.raiseNote")}</p>
    </div>}
  </div>
}

function presetOfBlocks(config: ResourcesConfig | null, blocks: number): Preset | null {
  return config?.Presets.find((preset) => preset.Blocks === blocks) ?? null
}

function ElevationDialog({ exerciseId, issues, config, onPickBlock, isVm, flush, onClose, onSent }: {
  exerciseId: string
  issues: DeviceOutside[]
  config: ResourcesConfig | null
  onPickBlock?: (issue: DeviceOutside, presetId: string) => void
  isVm?: (issue: DeviceOutside) => boolean
  flush: () => Promise<boolean>
  onClose: () => void
  onSent: (elevation: Elevation) => void
}) {
  const t = useT()
  const [reason, setReason] = useState("")
  // The block each device asks for; it starts at the device's own and is written to the working copy on change.
  const [picked, setPicked] = useState<Record<string, string>>({})
  const blockOf = (issue: DeviceOutside) => picked[`${issue.VariantID}:${issue.DeviceID}`] ?? presetOfBlocks(sizesOf(issue), issue.Blocks)?.ID ?? ""
  function sizesOf(issue: DeviceOutside) { return config && resourcesFor(isVm?.(issue) ? "vm" : "container", config) }
  const optionsOf = (issue: DeviceOutside) => { const sizes = sizesOf(issue); return sizes ? elevationPresets(sizes) : [] }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const trimmed = reason.trim()
  const tooLong = trimmed.length > ELEVATION_REASON_LIMIT

  async function submit() {
    setBusy(true)
    setError("")
    try {
      if (!(await flush())) { setError(t("admin.exPage.toast.saveFailed")); return }
      onSent(await requestElevation(exerciseId, trimmed))
      toast.success(t("exercises.answers.requestSent"))
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t("exercises.res.dialog.title")}</DialogTitle>
        <DialogDescription>{t("exercises.res.dialog.description")}</DialogDescription>
      </DialogHeader>
      <ul data-requested-values className="divide-y divide-border text-sm">
        {issues.map((issue) => <li key={`${issue.VariantID}:${issue.DeviceID}`} className="flex items-center justify-between gap-3 py-1.5">
          <span className="min-w-0 truncate font-medium">{issue.Name || t("exercises.res.unnamed")}</span>
          {config && onPickBlock && optionsOf(issue).length > 0
            ? <SelectMenu value={blockOf(issue)} disabled={busy} ariaLabel={t("exercises.res.dialog.block", { name: issue.Name || t("exercises.res.unnamed") })}
              onChange={(next) => { setPicked((current) => ({ ...current, [`${issue.VariantID}:${issue.DeviceID}`]: next })); onPickBlock(issue, next) }}
              options={optionsOf(issue).map((preset) => ({ value: preset.ID, label: presetOptionLabel(preset) }))}
              className="h-8 w-64 shrink-0" />
            : <span className="shrink-0 text-muted-foreground">{blockHint(issue.Blocks, issue.CPUMillicores, issue.MemoryBytes)}</span>}
        </li>)}
      </ul>
      <div className="space-y-1">
        <Label htmlFor="elevation-reason">{t("exercises.res.dialog.reason")}</Label>
        <Textarea id="elevation-reason" rows={4} value={reason} aria-invalid={tooLong} aria-describedby={tooLong ? "elevation-reason-error" : undefined} onChange={(event) => setReason(event.target.value)} />
        {tooLong && <p id="elevation-reason-error" role="alert" className="text-xs text-destructive">{t("exercises.res.dialog.reasonTooLong")}</p>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("admin.exPage.dialog.cancel")}</Button>
        <Button type="button" busy={busy} busyLabel={t("exercises.res.dialog.sending")} disabled={!trimmed || tooLong} onClick={() => void submit()}>{t("exercises.res.dialog.send")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

