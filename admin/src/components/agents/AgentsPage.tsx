"use client"

import { useT } from "@/i18n/useT"
import { useMemo, useState, type ReactNode } from "react"
import { MoreHorizontal, Plus } from "lucide-react"
import { LiveSign } from "@ui/live/LiveSign"
import {
  checkAgent, deleteAgent, listAgents, previewAgentDelete, renewAgentCertificate, rotateAgentAccessKey, updateAgent,
  type Agent, type DeletePreview,
} from "@/api/agents"
import { getCurrentCapacity, type CapacityObservation } from "@/api/infrastructure"
import { formatBytes, formatCpu } from "@/lib/infrastructureMonitoring"
import { getCapacity, type Capacity } from "@/api/resourceCalendar"
import { formatAmount } from "@/components/resources/resourceView"
import { CapacityCell, resourceOf, type Resource } from "./CapacityCell"
import { IndexTable } from "@ui/table/IndexTable"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { useRowSaves } from "@ui/table/useRowSaves"
import { localFacets, localPage, matchChoice, matchNumber, type LocalSpec } from "@ui/table/localList"
import type { FilterDef } from "@ui/table/filters"
import { Button } from "@/components/ui/button"
import { Badge as UiBadge, type BadgeTone } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { formatDateTime } from "@/lib/locale"
import { usePolling } from "@/lib/usePolling"
import { useRole } from "@/lib/useRole"
import { DeleteBlockedDialog, EditAgentDialog, EnrollDialog, ReconnectDialog, ReservationImpactList } from "./AgentDialogs"
import { CERT_WARN_DAYS, agentState, certDaysLeft, featureChips, unmetLines, type AgentState } from "./agentView"

const STATE_TONE: Record<AgentState, BadgeTone> = { online: "ok", unreachable: "warn", offline: "warn", disabled: "neutral", archived: "neutral" }

function Badge({ tone = "neutral", children, ...rest }: { tone?: BadgeTone; children: React.ReactNode; "data-testid"?: string }) {
  return <UiBadge {...rest} tone={tone} size="sm">{children}</UiBadge>
}

const STATES: AgentState[] = ["online", "unreachable", "offline", "disabled", "archived"]
const stateOf = (agent: Agent): AgentState => !agent.Enabled && !agent.ArchivedAt ? "disabled" : agentState(agent)
const stateText = (agent: Agent) => t(`admin.agents.state.${stateOf(agent)}`)
const sourceText = (agent: Agent) => t(`admin.agents.source.${agent.Source}`)
const certText = (agent: Agent) => agent.CertExpiresAt ? t("admin.agents.cert.until", { date: formatDateTime(agent.CertExpiresAt) }) : "—"

/** Why the agent is not used, line by line: below the platform frame, or what the last check answered. */
function problems(agent: Agent): string[] {
  if (agent.ArchivedAt) return []
  return [
    ...(agent.MeetsRequirements === false ? [t("admin.agents.requirements.unmetHint"), ...unmetLines(agent)] : []),
    ...(agentState(agent) !== "online" && agent.Error ? [agent.Error] : []),
  ]
}

const IDENTITY = "name"
const COLUMNS = [
  { key: IDENTITY, width: 220 }, { key: "state", width: 170 }, { key: "enabled", width: 115 }, { key: "cpu", width: 120 }, { key: "memory", width: 150 }, { key: "groups", width: 90 }, { key: "deviceMax", width: 200 },
  { key: "priority", width: 120 }, { key: "cert", width: 220 }, { key: "source", width: 170 }, { key: "features", width: 380 },
]
// Off until asked for in «Колонки»: the default set fits a 1440 screen beside the menu.
const HIDDEN = ["deviceMax", "cert", "source", "features"]
type CapacityAgent = NonNullable<Capacity["Agents"]>[number]
const rowKey = (agent: Agent) => agent.ID
const SPEC: LocalSpec<Agent> = {
  search: (agent) => `${agent.Name} ${agent.Endpoint ?? ""} ${agent.Tenant ?? ""}`,
  sort: {
    name: (agent) => agent.Name, state: (agent) => STATES.indexOf(stateOf(agent)), enabled: (agent) => Number(agent.Enabled), priority: (agent) => agent.Priority, groups: (agent) => agent.Groups,
    cpu: (agent) => !agent.Capacity.SeenAt ? -1 : agent.Capacity.CPUMillicores ?? Number.MAX_SAFE_INTEGER, memory: (agent) => !agent.Capacity.SeenAt ? -1 : agent.Capacity.MemoryBytes ?? Number.MAX_SAFE_INTEGER, cert: (agent) => Date.parse(agent.CertExpiresAt ?? "") || 0, source: sourceText,
  },
  match: {
    state: (agent, cond) => matchChoice([stateOf(agent)], cond),
    source: (agent, cond) => matchChoice([agent.Source], cond),
    problem: (agent, cond) => (problems(agent).length > 0) === (cond.v[0] === "true"),
    groups: (agent, cond) => matchNumber(agent.Groups, cond),
  },
}

type Action = "check" | "renew" | "rotate" | "preview" | "delete"
type Confirm = { kind: "clearCa"; agent: Agent } | { kind: "rotate"; agent: Agent } | { kind: "renew"; agent: Agent } | { kind: "delete"; agent: Agent; preview: DeletePreview }

export function AgentsPage({ slices }: { slices?: ReactNode } = {}) {
  const t = useT()
  const { can } = useRole()
  const canWrite = can("infrastructure.write")

  const [busy, setBusy] = useState<Record<string, Action | undefined>>({})
  // Another page sends here to add an agent: the form opens at once.
  const [enrolling, setEnrolling] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("add") === "1")
  const [editing, setEditing] = useState<Agent | null>(null)
  const [reconnecting, setReconnecting] = useState<Agent | null>(null)
  const [blocked, setBlocked] = useState<{ agent: Agent; preview: DeletePreview } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [confirmError, setConfirmError] = useState("")

  const saves = useRowSaves<Agent>(rowKey, (agent) => updateAgent(agent.ID, { Enabled: agent.Enabled }))
  const [live, setLive] = useState({ updatedAt: 0, offline: false })
  const defs = useMemo<FilterDef[]>(() => [
    { key: "state", label: t("admin.agents.col.state"), type: "choice", ops: ["in"], options: STATES.map((value) => ({ value, label: t(`admin.agents.state.${value}`) })) },
    { key: "source", label: t("admin.agents.col.source"), type: "choice", ops: ["in"], options: ["admin", "env"].map((value) => ({ value, label: t(`admin.agents.source.${value}`) })) },
    { key: "problem", label: t("admin.agents.col.problem"), type: "boolean" },
    { key: "groups", label: t("admin.agents.fact.groups"), type: "number", ops: ["gt", "lt", "eq"] },
  ], [t])
  // The removed agents are history: they are shown only when the state filter asks for them.
  const read = async (withArchived: boolean) => { await saves.settled(); const all = (await listAgents(withArchived)).Items ?? []; saves.remember(all, rowKey); return all }
  // What the labs reserve in each cluster; without it the table still says what each cluster gives.
  const [measured, setMeasured] = useState<CapacityObservation[]>([])
  const measure = () => getCurrentCapacity().then((rows) => setMeasured(Array.isArray(rows) ? rows : []), () => undefined)
  // The largest device a cluster takes is told by the resource calendar, not by the list of clusters.
  const [limits, setLimits] = useState<CapacityAgent[]>([])
  const readLimits = () => getCapacity().then((capacity) => setLimits(capacity?.Agents ?? []), () => undefined)
  const deviceMax = (agent: Agent) => {
    const max = limits.find((item) => item.ID === agent.ID)?.DeviceMax
    return max && (max.CPUMillicores || max.MemoryBytes) ? formatAmount(max) : ""
  }
  const observed = (agent: Agent) => measured.find((row) => row.AgentID === agent.ID)
  const usageText = (agent: Agent, resource: Resource) => {
    const { used, total } = resourceOf(agent, observed(agent), resource)
    const format = resource === "cpu" ? formatCpu : formatBytes
    return total === undefined && used === null ? "" : `${format(used)} / ${total === null ? t("admin.agents.capacity.unlimited") : format(total ?? null)}`
  }
  const list = useIndexList<Agent>({
    table: "admin.agents", columns: COLUMNS, identity: IDENTITY, hidden: HIDDEN, defs, defaultSort: { key: "priority", dir: "asc" }, rowId: rowKey,
    fetch: async (query) => {
      void measure()
      void readLimits()
      try {
        const page = localPage(await read(!!query.bag.state?.v.includes("archived")), query, SPEC)
        setLive({ updatedAt: Date.now(), offline: false })
        return page
      } catch (err) {
        setLive((now) => ({ ...now, offline: true }))
        throw err
      }
    },
  })
  const { refresh } = usePolling(async () => { list.reload() }, true)
  const upsert = (agent: Agent) => list.patch(agent.ID, agent)
  const setAction = (id: string, action: Action | undefined) => setBusy((current) => ({ ...current, [id]: action }))

  async function run(agent: Agent, action: Action, call: () => Promise<Agent>, done?: (saved: Agent) => void) {
    setAction(agent.ID, action)
    try {
      const saved = await call()
      upsert(saved)
      done?.(saved)
    } catch (err) {
      toastApiError(err, () => void run(agent, action, call, done))
    } finally {
      setAction(agent.ID, undefined)
    }
  }

  const check = (agent: Agent) => run(agent, "check", () => checkAgent(agent.ID), (saved) => {
    if (saved.Healthy) toast.success(t("admin.agents.check.ok", { name: saved.Name, ms: saved.LatencyMs }))
    else toast.error(t("admin.agents.check.failed", { name: saved.Name, error: saved.Error || t("admin.agents.check.noAnswer") }))
  })

  async function startDelete(agent: Agent) {
    setAction(agent.ID, "preview")
    try {
      const preview = await previewAgentDelete(agent.ID)
      if (preview.RunningGroups > 0) setBlocked({ agent, preview })
      else { setConfirmError(""); setConfirm({ kind: "delete", agent, preview }) }
    } catch (err) {
      toastApiError(err, () => void startDelete(agent))
    } finally {
      setAction(agent.ID, undefined)
    }
  }

  async function runConfirm() {
    if (!confirm) return
    setConfirmBusy(true)
    setConfirmError("")
    const { agent } = confirm
    try {
      if (confirm.kind === "delete") {
        await deleteAgent(agent.ID)
        toast.success(t("admin.agents.delete.done", { name: agent.Name }))
        setConfirm(null)
        void refresh(true)
      } else if (confirm.kind === "clearCa") {
        upsert(await updateAgent(agent.ID, { ClearCA: true }))
        toast.success(t("admin.agents.clearCa.done", { name: agent.Name }))
        setConfirm(null)
      } else {
        const saved = await (confirm.kind === "rotate" ? rotateAgentAccessKey : renewAgentCertificate)(agent.ID)
        upsert(saved)
        toast.success(t(confirm.kind === "rotate" ? "admin.agents.rotate.done" : "admin.agents.renew.done", { name: agent.Name }))
        setConfirm(null)
      }
    } catch (err) {
      setConfirmError(localizedError(err))
    } finally {
      setConfirmBusy(false)
    }
  }

  const menu = (agent: Agent) => <DropdownMenu>
    <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label={t("admin.agents.actions", { name: agent.Name })}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={() => void check(agent)}>{t("admin.agents.action.check")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setEditing(agent)}>{t("admin.agents.action.edit")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setReconnecting(agent)}>{t("admin.agents.action.reconnect")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => { setConfirmError(""); setConfirm({ kind: "renew", agent }) }}>{t("admin.agents.action.renew")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">{t("admin.agents.menu.danger")}</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => { setConfirmError(""); setConfirm({ kind: "rotate", agent }) }}>{t("admin.agents.action.rotate")}</DropdownMenuItem>
      {agent.HasCA && <DropdownMenuItem onSelect={() => { setConfirmError(""); setConfirm({ kind: "clearCa", agent }) }}>{t("admin.agents.action.clearCa")}</DropdownMenuItem>}
      <DropdownMenuItem className="text-destructive" onSelect={() => void startDelete(agent)}>{t("admin.agents.action.delete")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
  const editable = (agent: Agent) => canWrite && !agent.ArchivedAt
  const lines = (first: ReactNode, second: string) => <span className="block min-w-0"><span className="block truncate">{first}</span><span className="block truncate text-xs text-muted-foreground" data-overflow-tip={second}>{second}</span></span>
  const width = Object.fromEntries(COLUMNS.map((column) => [column.key, column.width]))
  const columns: ColumnDef<Agent>[] = [
    { key: IDENTITY, label: t("admin.agents.form.name"), sort: "name", width: width.name, grow: 200, text: (agent) => agent.Name, cell: (agent) => lines(
      editable(agent) ? <button type="button" className="ib-table__name max-w-full truncate text-primary hover:underline" onClick={() => setEditing(agent)}>{agent.Name}</button> : <span className="ib-table__name">{agent.Name}</span>,
      [agent.Endpoint, agent.Tenant].filter(Boolean).join(" · ") || "—") },
    { key: "state", label: t("admin.agents.col.state"), sort: "state", width: width.state, text: stateText, cell: (agent) => {
      const why = problems(agent)
      return <span className="inline-flex flex-wrap items-center gap-1.5">
        <Badge tone={STATE_TONE[stateOf(agent)]}>{stateText(agent)}</Badge>
        {why.length > 0 && <HoverTooltip text={why.join("\n")}><button type="button" aria-label={why.join(", ")} data-testid="agent-problem"><Badge tone="warn">{t("admin.agents.col.problem")}</Badge></button></HoverTooltip>}
      </span>
    } },
    { key: "enabled", label: t("admin.agents.col.enabled"), sort: "enabled", firstDesc: true, width: width.enabled, text: (agent) => t(agent.Enabled ? "ui.table.yes" : "ui.table.no"), cell: (agent) => agent.ArchivedAt ? "—"
      : <Switch checked={agent.Enabled} onCheckedChange={(Enabled) => saves.change(list.patch, agent, { Enabled })} disabled={!canWrite} aria-label={t("admin.agents.enabledLabel", { name: agent.Name })} /> },
    { key: "cpu", label: t("admin.agents.col.cpu"), sort: "cpu", firstDesc: true, width: width.cpu, text: (agent) => usageText(agent, "cpu"), cell: (agent) => <CapacityCell agent={agent} observation={observed(agent)} resource="cpu" /> },
    { key: "memory", label: t("admin.agents.col.memory"), sort: "memory", firstDesc: true, width: width.memory, drop: 6, text: (agent) => usageText(agent, "memory"), cell: (agent) => <CapacityCell agent={agent} observation={observed(agent)} resource="memory" /> },
    { key: "groups", label: t("admin.agents.col.groups"), sort: "groups", firstDesc: true, width: width.groups, drop: 5, text: (agent) => String(agent.Groups), cell: (agent) => agent.Groups },
    { key: "deviceMax", label: t("admin.agents.col.deviceMax"), width: width.deviceMax, drop: 3, text: deviceMax, cell: (agent) => deviceMax(agent) || "—" },
    { key: "priority", label: t("admin.agents.fact.priority"), sort: "priority", width: width.priority, drop: 4, text: (agent) => String(agent.Priority), cell: (agent) => agent.Priority },
    { key: "cert", label: t("admin.agents.fact.cert"), sort: "cert", dim: true, width: width.cert, drop: 2, text: certText, cell: (agent) => { const days = certDaysLeft(agent); return <span className={days !== null && days < CERT_WARN_DAYS ? "text-[var(--ib-warn)]" : undefined}>{certText(agent)}</span> } },
    { key: "source", label: t("admin.agents.col.source"), sort: "source", dim: true, width: width.source, drop: 1, text: sourceText, cell: sourceText },
    { key: "features", label: t("admin.agents.col.features"), dim: true, width: width.features, grow: 160, drop: 1, text: (agent) => (featureChips(agent) ?? []).join(", "), cell: (agent) => (featureChips(agent) ?? [t("admin.agents.feature.unknown")]).join(" · ") },
  ]

  return <div className="ib-index">
    <IndexTable<Agent> underHead={slices} list={list} columns={columns} identity={IDENTITY} title={t("admin.nav.clusters")} rowId={rowKey} rowLabel={(agent) => agent.Name}
      defs={defs} facets={async (def, others) => localFacets(await read(true), def, others, SPEC)} searchLabel={t("admin.agents.search")} errorLabel={t("admin.agents.error.load")}
      emptyLabel={t("admin.agents.emptyFiltered")} emptyInitialLabel={t(canWrite ? "admin.agents.empty" : "admin.agents.emptyReadonly")} actionsLabel={t("admin.resources.col.actions")} actionsWidth={96}
      exportName="agents"
      actions={<><LiveSign updatedAt={live.updatedAt} offline={live.offline} />{canWrite && <Button type="button" onClick={() => setEnrolling(true)}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.agents.add")}</Button>}</>}
      emptyAction={canWrite && <Button type="button" onClick={() => setEnrolling(true)}><Plus aria-hidden="true" className="h-4 w-4" />{t("admin.agents.add")}</Button>}
      rowActions={(agent) => <span className="flex items-center justify-end gap-1">{busy[agent.ID] && <Spinner size="sm" label={t(`admin.agents.working.${busy[agent.ID]}`)} />}{editable(agent) && menu(agent)}</span>} />

    {/* The address alone opens nothing for someone without the right to add. */}
    {enrolling && canWrite && <EnrollDialog onClose={() => setEnrolling(false)} onDone={(agent) => { setEnrolling(false); toast.success(t("admin.agents.add.done", { name: agent.Name })); void refresh(true) }} />}
    {editing && <EditAgentDialog agent={editing} onClose={() => setEditing(null)} onDone={(agent, close) => { upsert(agent); setEditing(close ? null : agent); toast.success(t("admin.agents.edit.done", { name: agent.Name })) }} />}
    {reconnecting && <ReconnectDialog agent={reconnecting} onClose={() => setReconnecting(null)} onDone={(agent) => { upsert(agent); setReconnecting(null); toast.success(t("admin.agents.reconnect.done", { name: agent.Name })) }} />}
    {blocked && <DeleteBlockedDialog agent={blocked.agent} preview={blocked.preview} onClose={() => setBlocked(null)} />}

    <ConfirmDialog open={confirm !== null} onCancel={() => { if (!confirmBusy) setConfirm(null) }} busy={confirmBusy} busyLabel={t(confirm?.kind === "delete" ? "busy.deleting" : confirm?.kind === "clearCa" ? "busy.removing" : confirm?.kind === "rotate" ? "busy.replacing" : "busy.updating")} error={confirmError}
      tone={confirm?.kind === "delete" || confirm?.kind === "clearCa" ? "danger" : "default"}
      title={confirm ? t(`admin.agents.${confirm.kind}.title`, { name: confirm.agent.Name }) : ""}
      description={confirm ? t(`admin.agents.${confirm.kind}.body`) : undefined}
      confirmLabel={confirm ? t(`admin.agents.${confirm.kind}.confirm`) : ""}
      onConfirm={() => void runConfirm()}>
      {confirm?.kind === "delete" && <ReservationImpactList preview={confirm.preview} />}
    </ConfirmDialog>
  </div>
}
