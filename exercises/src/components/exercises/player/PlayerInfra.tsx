"use client"

// The «Інфраструктура» tab: the state of the lab, its time, the VPN, every machine with its access and the scheme the
// platform draws.
import { useState } from "react"
import { CopyBlock } from "@/components/exercises/CopyBlock"
import { Copy, Database, Eye, EyeOff, Globe, Maximize2, Monitor, Settings2, Shield, ShieldCheck, Terminal, TriangleAlert } from "lucide-react"
import { useT } from "@/i18n/useT"
import type { DeploySignIn, DeployStatus } from "@/api/exercises/deploy"
import type { NormalizedDevice, NormalizedTopology } from "@/api/exercises/versions"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { labNodeInfo } from "@/lib/labTopology"
import { startingNote } from "@/lib/deviceLive"
import { stageFor } from "@/lib/testLab"
import { useLongWait } from "@/lib/useLabWaitStage"
import { stageText } from "@/components/exercises/editor/test/DeviceList"
import { cn } from "@/utils/cn"
import { SchemaView } from "@/components/exercises/editor/test/SchemaView"
import type { LabAccess } from "@/components/exercises/editor/test/windows"

export type LabState = "off" | "starting" | "running" | "failed"

/** The devices a VPN gateway of the module leads to, over its network links (a console cable carries no network). */
function behindVpn(topology: NormalizedTopology): ReadonlySet<string> {
  const reached = new Set(topology.Devices.filter((device) => device.Type === "vpn_gateway").map((device) => device.ID))
  const links = topology.Connections.filter((connection) => connection.Kind !== "console").map((connection) => connection.Endpoints.map((end) => end.DeviceID))
  for (let grew = true; grew;) {
    grew = false
    for (const ends of links) {
      if (!ends.some((id) => reached.has(id))) continue
      for (const id of ends) if (!reached.has(id)) { reached.add(id); grew = true }
    }
  }
  return reached
}

function Value({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const t = useT()
  const [shown, setShown] = useState(false)
  const small = "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
  return <>
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd data-copy-row className="flex min-w-0 items-center gap-1 font-mono text-sm text-foreground">
      <span className="min-w-0 break-all">{secret && !shown ? "••••••••" : value}</span>
      {secret && <button type="button" className={small} aria-pressed={shown} aria-label={t(shown ? "academy.player.password.hide" : "academy.player.password.show")} onClick={() => setShown(!shown)}>
        {shown ? <EyeOff aria-hidden="true" size={14} /> : <Eye aria-hidden="true" size={14} />}</button>}
      <HoverTooltip text={t("academy.player.copy")}><button type="button" data-copy-button className={small} aria-label={t("academy.player.copyNamed", { value: label })}
        onClick={() => { void navigator.clipboard?.writeText(value).catch(() => undefined); toast.success(t("academy.player.copied", { value: label })) }}><Copy aria-hidden="true" size={14} /></button></HoverTooltip>
    </dd>
  </>
}

export function PlayerInfra({ state, topology, status, access, open, vpnConnected, hasVpn, schema, note, onStart, onOpen, onVpn, onFull }: {
  state: LabState
  topology: NormalizedTopology
  status: DeployStatus | null
  access: LabAccess[]
  open: ReadonlySet<string>
  vpnConnected: boolean
  /** The lab has a VPN gateway. */
  hasVpn: boolean
  /** False where the schema would tell what the task asks to find. */
  schema: boolean
  /** A quiet line about the lab (a warning of its images). */
  note?: string | null
  onFull: () => void
  onStart: () => void
  onOpen: (item: LabAccess) => void
  onVpn: () => void
}) {
  const t = useT()
  const [selected, setSelected] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const nodes = topology.Devices.filter((device) => device.Type === "node")
  const running = state === "running"
  const tunnelled = behindVpn(topology)
  const longWait = useLongWait(running ? null : status)
  const icons = (topology.VisualRender?.icons ?? {}) as Record<string, string>

  // A click on the scheme picks the machine and brings its row into view; nothing about access is drawn twice.
  const pick = (id: string | null) => {
    setSelected(id)
    if (id) document.getElementById("player-machine-" + id)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" })
  }

  const row = (device: NormalizedDevice) => {
    const info = labNodeInfo(topology, device.ID, status)
    const address = info?.kind === "device" ? info.interfaces[0]?.address : null
    const ways = access.filter((item) => item.device === device.Name)
    const Icon = ways[0]?.kind === "http" ? Globe : ways[0]?.kind === "terminal" ? Terminal : ways[0]?.kind === "vnc" ? Monitor : Database
    const entries = (status?.SignIn ?? []).filter((entry) => entry.Device === device.Name)
    const stage = stageFor(device, status)
    const lines = entries.length > 0 ? entries : [{ Device: device.Name, Find: false }]
    return <li key={device.ID} id={"player-machine-" + device.ID} data-device={device.Name} data-selected={selected === device.ID || undefined}
      onMouseEnter={() => setHovered(device.ID)} onMouseLeave={() => setHovered(null)}
      className={cn("space-y-2 border-t border-border px-2 py-3", selected === device.ID && "rounded-md bg-muted")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Icon aria-hidden="true" size={16} className="shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 basis-32 text-sm"><span className="font-mono font-semibold text-foreground">{device.Name}</span> <span className="text-xs text-muted-foreground">{t(ways[0] ? `academy.player.machine.${ways[0].kind}` : icons[device.ID] === "database" ? "academy.player.machine.database" : "academy.player.machine.server")}</span></p>
        {ways.length === 0 ? <span className="text-xs text-muted-foreground">{t(tunnelled.has(device.ID) ? "academy.player.vpnOnly" : "academy.player.noAccess")}</span>
          : ways.map((item) => <Button key={item.id} type="button" variant="outline" disabled={!item.ready} aria-pressed={open.has(item.id)} onClick={() => onOpen(item)}
            aria-label={t(item.kind === "http" ? "academy.player.open.web" : item.kind === "terminal" ? "academy.player.open.terminal" : "academy.player.open.screen") + " " + device.Name + (ways.filter((other) => other.kind === "http").length > 1 && item.kind === "http" ? ":" + item.port : "")}>
            {t("academy.player.open.short")}{ways.filter((other) => other.kind === "http").length > 1 && item.kind === "http" ? " :" + item.port : ""}
          </Button>)}
      </div>
      {(stage.kind === "failed" || stage.kind === "initFailed") && <p role="alert" className="flex items-start gap-2 pl-7 text-sm text-foreground">
        <TriangleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-[var(--ib-warn)]" />
        {stage.kind === "initFailed" && stage.reason ? t("ed.d.dev.initFailedReason", { reason: stage.reason }) : stageText(stage, status?.Devices?.find((entry) => entry.Name === device.Name))}</p>}
      {lines.map((line: DeploySignIn, index) => <div key={index} className="space-y-1 pl-7">
        {line.Name && lines.length > 1 && <p className="text-xs font-semibold text-foreground">{line.Name}</p>}
        <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3">
          {(line.Address ?? address) && <Value label={t("academy.player.conn.address")} value={(line.Address ?? address)!} />}
          {line.Port !== undefined && <Value label={t("academy.player.conn.port")} value={String(line.Port)} />}
          {line.User && <Value label={t("academy.player.conn.user")} value={line.User} />}
          {line.Password && <Value label={t("academy.player.conn.password")} value={line.Password} secret />}
        </dl>
        {line.Find && <p className="text-sm text-muted-foreground">{t("academy.player.conn.find")}</p>}
        {line.Command && <CopyBlock value={line.Command} openUrl="" labels={{ copy: t("admin.exCopy.copy"), copied: t("admin.exCopy.copied"), open: t("admin.exCopy.open"), copyFailed: t("admin.exCopy.failed") }} />}
      </div>)}
    </li>
  }

  if (state === "failed") return <LoadError className="flex-1" message={t("academy.player.lab.failedTitle")} help={t("academy.player.lab.failedText")} onRetry={onStart} />
  // The lab starts by itself: until it is there, one quiet line; a long start also shows how far every machine is.
  if (!running) {
    const queue = status?.Queue?.Position ? t("ed.d.dock.queue", { position: status.Queue.Position, length: status.Queue.Length }) : null
    const ready = nodes.filter((device) => stageFor(device, status).kind === "ready").length
    const line = ready > 0 ? t("academy.player.line.startingCount", { ready, total: nodes.length }) : t("academy.player.line.starting")
    return <div className="flex flex-1 flex-col gap-4">
      <LoadingArea className="min-h-48 flex-1" label={line} message={line} note={queue ?? (longWait ? startingNote(status?.Queue, true) ?? undefined : undefined)} />
      {longWait && status && <ul aria-label={t("academy.player.machines")}>{nodes.map((device) => <li key={device.ID} className="flex justify-between gap-3 border-t border-border py-2 text-sm">
        <span className="font-mono text-foreground">{device.Name}</span><span className="text-right text-muted-foreground">{stageText(stageFor(device, status), status.Devices?.find((entry) => entry.Name === device.Name))}</span></li>)}</ul>}
    </div>
  }

  return <div className="w-full space-y-4">
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
    {/* Connected: one quiet line, the instruction is folded away behind its button. */}
    {!hasVpn ? null : vpnConnected ? <div className="flex items-center gap-2 text-sm text-foreground">
      <ShieldCheck aria-hidden="true" size={16} className="text-[var(--ib-ok)]" />
      <p role="status">{t("academy.player.vpn.connected")}</p>
      <HoverTooltip text={t("academy.player.vpn.setup")}><Button type="button" variant="ghost" size="icon" aria-label={t("academy.player.vpn.setup")} onClick={onVpn}><Settings2 aria-hidden="true" size={16} /></Button></HoverTooltip>
    </div> : <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3">
      <Shield aria-hidden="true" size={16} />
      <p className="min-w-0 flex-1 text-sm font-medium text-foreground">{t("academy.player.vpn.title")}</p>
      <Button type="button" onClick={onVpn}>{t("academy.player.vpn.connectShort")}</Button>
    </div>}
    {schema && <section aria-label={t("ed.d.schema.title")}>
      <div className="relative h-80 overflow-hidden rounded-lg border border-border">
        <SchemaView topology={topology} status={status} selected={hovered ?? selected} onSelect={pick} />
        <div className="absolute right-2 top-2"><HoverTooltip text={t("ed.d.schema.full")}><Button type="button" variant="outline" size="icon" aria-label={t("ed.d.schema.full")} onClick={onFull}><Maximize2 aria-hidden="true" size={16} /></Button></HoverTooltip></div>
      </div>
    </section>}
    <ul aria-label={t("academy.player.machines")}>{nodes.map(row)}</ul>
  </div>
}
