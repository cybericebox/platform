"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { ChevronDown, LayoutGrid, Maximize2, Minimize2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { containerNameError, emptyDevice, type DraftFormValues } from "@/lib/exerciseSchemas"
import { emptyGateway, gatewayNameError, isConsoleCable } from "@/lib/editor/schemas/infra"
import { canJoinConsoleCable, canStartConsoleCable } from "@/lib/editor/consolePorts"
import { defenderNamesDevice } from "@/lib/editor/defender"
import { opponentsNamingDevice, renameDeviceOpponentsInForm } from "@/lib/editor/opponentRefs"
import { countGatewayRefs, renameGatewayInForm, rewriteGatewayRefs, rewriteStoryGateway } from "@/lib/editor/gatewayRefs"
import type { DeviceSection, InfraView } from "@/lib/editorPosition"
import { availableDevicePorts, shortForwardingPort } from "@/lib/topologyPorts"
import { deliveriesOfTask } from "@/lib/editor/refs"
import { type DeviceType } from "@/api/exercises/versions"
import { gatewayKindOf, isGatewayType, type GatewayDeviceType } from "@/lib/gatewayTypes"
import { useEditorPosition } from "../../EditorPosition"
import { TopologyConnectionDialog } from "../../TopologyConnectionDialog"
import { TopologyDiagram } from "../../TopologyDiagram"
import { TopologyGlyph } from "../../TopologyGlyph"
import { SidePanel, SummaryList, ViewToolbar } from "../kit"
import { useEditor } from "../context"
import { useMaxLabGateways } from "../gatewayLimit"
import { EmptyState } from "@/components/ui/empty-state"
import { FieldHelp } from "@/components/ui/field-help"
import { ActionsSlotContext } from "./ActionsSlot"
import { CableSwatch, ConnectionsTable } from "./ConnectionsTable"
import { DeviceDialog } from "./DeviceDialog"
import { DevicesTable } from "./DevicesTable"
import { LayoutProblems } from "./LayoutProblems"
import { withoutStartAfter } from "@/lib/editor/startOrder"
import { GatewayDialog } from "./GatewayDialog"
import { NodePanel } from "./NodePanel"
import { VariablesTable } from "./VariablesTable"
import { DefenseView } from "./DefenseView"
import { ConsoleLinesNotice, useConsoleLimits } from "../consoleLines"
import { focusFieldSoon } from "./focus"
import type { VariableUse } from "./varUsage"
import { cn } from "@/utils/cn"

const VIEWS: InfraView[] = ["diagram", "devices", "connections", "vars", "defense"]
const GATEWAY_OPTIONS: { type: GatewayDeviceType; label: string; prefix: string }[] = [
  { type: "vpn_gateway", label: "admin.exTopo.vpn", prefix: "vpn" },
  { type: "internet_gateway", label: "admin.exTopo.internet", prefix: "internet" },
]
const DEVICE_OPTIONS: { type: DeviceType; label: string; prefix: string }[] = [
  { type: "node", label: "admin.exTopo.type.container", prefix: "host" },
  { type: "unmanaged-switch", label: "admin.exTopo.type.switch", prefix: "sw" },
  { type: "hub", label: "admin.exTopo.type.hub", prefix: "hub" },
]
const PANEL_WIDTH = "xl:w-[23.75rem]"

/**
 * “Infrastructure” of one variant: the sub-view row (Diagram, Devices, Connections, Variables), the schema canvas with the one
 * side panel, the tables, and the dialogs of the nodes. The form owns the topology; only the view, the selection and
 * transient actions live here (the opened node and its section are the editor's position, so “Go to” can open them).
 */
export function InfraWorkspace() {
  const t = useT()
  const { variantIndex, disabled, resources, goTo, addRequested, takeAddRequest } = useEditor()
  // Sent here to add something (a gateway for a placeholder): the «Add» menu is open already.
  const [addOpen, setAddOpen] = useState(false)
  const [wasRequested, setWasRequested] = useState(false)
  if (addRequested !== wasRequested) { setWasRequested(addRequested); if (addRequested) setAddOpen(true) }
  useEffect(() => { if (addRequested) takeAddRequest() }, [addRequested, takeAddRequest])
  const { control, getValues, setValue } = useFormContext<DraftFormValues>()
  const base = `Variants.${variantIndex}.Topology` as const
  // The base of this variant, read here from the form: the editor's own value can lag behind a variant switch.
  const linkedTo = useWatch({ control, name: `Variants.${variantIndex}.LinkedTo` })
  const variantIds = useWatch({ control, name: "Variants", compute: (variants: DraftFormValues["Variants"]) => variants.map((variant) => variant.ID) })
  const ownBase = linkedTo ? variantIds.findIndex((id) => id !== "" && id === linkedTo) : -1
  const baseIndex = ownBase
  const linked = baseIndex >= 0
  const readOnly = disabled || linked
  const topology = useWatch({ control, name: base })
  const opponents = useWatch({ control, name: `Variants.${variantIndex}.Opponents` })
  const defender = useWatch({ control, name: `Variants.${variantIndex}.Defender` })
  const diagramTopology = useDeferredValue(topology)
  const devices = topology?.Devices ?? []
  const maxGateways = useMaxLabGateways()
  const gatewayCount = devices.filter((device) => isGatewayType(device.Type)).length
  const gatewayAddBlockedReason = maxGateways !== null && gatewayCount >= maxGateways ? t("ed.c.gw.limitReached", { max: maxGateways }) : null
  const [view, setView] = useEditorPosition("infraView")
  const [openNode, setOpenNode] = useEditorPosition("openNode")
  const [section, setSection] = useEditorPosition("deviceSection")
  const [selected, setSelected] = useState<string | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null)
  const [expandedConnection, setExpandedConnection] = useState<number | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null)
  const [pendingEdgeRemoval, setPendingEdgeRemoval] = useState<number | null>(null)
  const [confirmArrange, setConfirmArrange] = useState(false)
  const [arranged, setArranged] = useState(0)
  const [connectMode, setConnectMode] = useState(false)
  // What the connect mode makes: a network link between two NICs, or a console cable between a serial and a console port.
  const [connectKind, setConnectKind] = useState<"network" | "console">("network")
  const [linkNodes, setLinkNodes] = useState<string[]>([])
  const [fullscreen, setFullscreen] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const canvasView = view === "diagram"
  // «Defense» is offered only to a module that already holds such data (its own, or the base's for a linked variant).
  const held = useWatch({ control, name: `Variants.${Math.max(baseIndex, 0)}` })
  const defends = Boolean(opponents?.length || defender || held?.Opponents?.length || held?.Defender)
  const views = defends ? VIEWS : VIEWS.filter((item) => item !== "defense")
  const activeView: InfraView = views.includes(view) ? view : "diagram"
  const returnFocus = useRef<HTMLElement | null>(null)

  const connectionsOf = (key: string) => (topology?.Connections ?? []).filter((connection) => connection.Endpoints.some((endpoint) => endpoint.DeviceID === key))
  const nodeExists = (key: string) => devices.some((device) => device.ID === key)

  // A node that is gone (deleted, or another variant) cannot stay selected or open.
  useEffect(() => {
    if (!topology) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the selection follows the nodes that exist
    if (selected && !nodeExists(selected)) setSelected(null)
    if (openNode && !nodeExists(openNode)) setOpenNode("")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nodeExists reads topology
  }, [topology, selected, openNode])

  useEffect(() => {
    if (!connectMode || linkNodes.length === 2) return
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setConnectMode(false); setLinkNodes([]) } }
    document.addEventListener("keydown", onEscape)
    return () => document.removeEventListener("keydown", onEscape)
  }, [connectMode, linkNodes.length])

  useEffect(() => {
    if (!fullscreen) return
    const onChange = () => { if (!document.fullscreenElement) setFullscreen(false) }
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [fullscreen])

  const visualPatch = (key: "positions" | "labelOffsets" | "portLabelOffsets", id: string, value: { x: number; y: number }) => {
    const visual = getValues(`${base}.VisualRender`) ?? {}
    const current = visual[key] && typeof visual[key] === "object" && !Array.isArray(visual[key]) ? visual[key] as Record<string, unknown> : {}
    setValue(`${base}.VisualRender`, { ...visual, version: 1, [key]: { ...current, [id]: value } }, { shouldDirty: true })
  }

  function pinPositions(positions: Record<string, { x: number; y: number }>, canvas: { width: number; height: number }) {
    for (const [id, position] of Object.entries(positions)) visualPatch("positions", id, position)
    setValue(`${base}.VisualRender`, { ...getValues(`${base}.VisualRender`), canvas }, { shouldDirty: true })
  }

  /** Forgets every place set by hand (devices, names, port labels): the schema is drawn from its cables again. */
  function arrange() {
    const visual = { ...getValues(`${base}.VisualRender`) }
    if (hasOwnPlaces()) {
      delete visual.positions
      delete visual.labelOffsets
      delete visual.portLabelOffsets
      delete visual.canvas
      setValue(`${base}.VisualRender`, visual, { shouldDirty: true })
    }
    setConfirmArrange(false)
    setArranged((count) => count + 1)
  }

  function hasOwnPlaces(): boolean {
    const visual = getValues(`${base}.VisualRender`) ?? {}
    return ["positions", "labelOffsets", "portLabelOffsets"].some((key) => Object.keys((visual[key] ?? {}) as object).length > 0)
  }

  function addDevice(type: DeviceType, position?: { x: number; y: number }) {
    const option = DEVICE_OPTIONS.find((candidate) => candidate.type === type)!
    const names = new Set(devices.map((device) => device.Name))
    let number = 1
    while (names.has(`${option.prefix}-${number}`)) number++
    const device = emptyDevice()
    device.Name = `${option.prefix}-${number}`
    device.Type = type
    if (type !== "node") device.Interfaces = []
    setValue(`${base}.Devices`, [...getValues(`${base}.Devices`), device], { shouldDirty: true, shouldValidate: true })
    if (position) visualPatch("positions", device.ID, position)
    setView("diagram")
    setSelected(device.ID)
    setSelectedEdge(null)
  }

  function addGateway(type: GatewayDeviceType, position?: { x: number; y: number }) {
    if (gatewayAddBlockedReason) return
    const option = GATEWAY_OPTIONS.find((candidate) => candidate.type === type)!
    const current = getValues(`${base}.Devices`)
    const names = new Set(current.map((device) => device.Name))
    let number = 1
    while (names.has(`${option.prefix}-${number}`)) number++
    const gateway = emptyGateway(type, `${option.prefix}-${number}`)
    setValue(`${base}.Devices`, [...current, gateway], { shouldDirty: true, shouldValidate: true })
    if (position) visualPatch("positions", gateway.ID, position)
    setView("diagram")
    setSelected(gateway.ID)
    setSelectedEdge(null)
  }

  function renameNode(key: string, draft: string): string | null {
    const name = draft.trim()
    const index = devices.findIndex((candidate) => candidate.ID === key)
    if (index < 0) return null
    const device = devices[index]
    const error = device.Type === "node" ? containerNameError(name) : isGatewayType(device.Type) ? gatewayNameError(name) : name ? null : t("admin.ex.val.deviceDisplayName")
    if (error) return error
    if (devices.some((candidate) => candidate.ID !== key && candidate.Name === name)) return t("admin.ex.err.deviceNameDuplicate")
    if (name === device.Name) return null
    if (isGatewayType(device.Type)) renameGatewayInForm({ getValues, setValue }, variantIndex, key, name)
    else {
      renameDeviceOpponentsInForm({ getValues, setValue }, variantIndex, key, device.Name, name)
      setValue(`${base}.Devices.${index}.Name`, name, { shouldDirty: true, shouldValidate: true })
    }
    return null
  }

  /** Opens the editor of a node (a dialog); a field path focuses the exact control once the section is there. */
  const openEditor = useCallback((key: string, nextSection: DeviceSection = "main", field?: string[]) => {
    returnFocus.current = document.activeElement as HTMLElement | null
    setSelected(key)
    setSelectedEdge(null)
    setSection(nextSection)
    setOpenNode(key)
    if (field) focusFieldSoon(field)
  }, [setSection, setOpenNode, setSelected, setSelectedEdge])

  function closeEditor() {
    setOpenNode("")
    window.setTimeout(() => returnFocus.current?.focus?.(), 0)
  }

  function openUse(use: VariableUse) {
    if (use.kind === "device") openEditor(use.deviceId, use.section, use.field)
    else goTo({ tab: "tasks", variant: variantIndex, task: use.taskIndex, condition: use.conditionIndex })
  }

  // Connections: who can still take one. A network link needs a free NIC at both ends; a console cable a free serial port at one
  // end and a free console port at the other (never a switch, a hub or a gateway: they have no ports).
  const connections = topology?.Connections ?? []
  const networkUnavailable = devices.filter((device) => availableDevicePorts({ Connections: connections }, device).length === 0).map((device) => device.ID)
  const firstConsoleEnd = connectMode && connectKind === "console" && linkNodes.length === 1 ? devices.find((device) => device.ID === linkNodes[0]) : undefined
  const consoleUnavailable = devices.filter((device) => !canStartConsoleCable(connections, device) ||
    (firstConsoleEnd !== undefined && device.ID !== firstConsoleEnd.ID && !canJoinConsoleCable(connections, firstConsoleEnd, device))).map((device) => device.ID)
  const unavailableNodes = connectMode && connectKind === "console" ? consoleUnavailable : networkUnavailable
  const nodeCount = devices.length
  const linkUnavailableReason = nodeCount < 2 ? t("admin.exTopo.needTwoDevices") : nodeCount - networkUnavailable.length < 2 ? t("admin.exTopo.needFreePorts") : null
  const consoleLimits = useConsoleLimits()
  const consoleUnavailableReason = connections.filter(isConsoleCable).length >= consoleLimits.cables ? t("ed.c.port.val.cablesMax", { max: consoleLimits.cables })
    : devices.some((a) => devices.some((b) => canJoinConsoleCable(connections, a, b))) ? null : t("ed.c.cable.needPorts")
  const usesConsoleLines = connections.some(isConsoleCable) || devices.some((device) => device.ConsolePorts.length + device.SerialPorts.length > 0)
  const pendingPair = connectMode && linkNodes.length === 2 ? linkNodes as [string, string] : null

  function selectNode(key: string) {
    if (connectMode && unavailableNodes.includes(key)) return
    if (!connectMode) { setSelected(key); setSelectedEdge(null); return }
    setLinkNodes((current) => current.length === 0 || current.length === 2 ? [key] : current[0] === key ? [] : [current[0], key])
  }
  /** Starts the connect mode. The node panel closes: on a phone it is a sheet over the canvas and would hide the nodes to pick. */
  function startConnect(first?: string, kind: "network" | "console" = "network") {
    setSelected(null)
    setSelectedEdge(null)
    setConnectKind(kind)
    setConnectMode(true)
    setLinkNodes(first ? [first] : [])
  }
  const cancelConnect = () => { setConnectMode(false); setLinkNodes([]) }

  function nodeName(key: string): string {
    return devices.find((device) => device.ID === key)?.Name || t("admin.exTopo.unnamedDevice")
  }
  function connectionName(index: number) {
    const [first, second] = topology?.Connections[index]?.Endpoints ?? []
    const side = (endpoint: typeof first) => !endpoint ? "—" : `${nodeName(endpoint.DeviceID)} · ${endpoint.Interface ? shortForwardingPort(endpoint.Interface) : "—"}`
    return { first: side(first), second: side(second) }
  }

  function cableWords(index: number): string {
    return isConsoleCable(topology?.Connections[index] ?? {}) ? t("ed.c.edge.consoleSubtitle") : t("ed.c.edge.subtitle")
  }

  function confirmRemoval() {
    if (!pendingRemoval) return
    const target = pendingRemoval
    const removed = devices.find((device) => device.ID === target)
    setValue(`${base}.Connections`, getValues(`${base}.Connections`).filter((connection) => !connection.Endpoints.some((endpoint) => endpoint.DeviceID === target)), { shouldDirty: true, shouldValidate: true })
    let rest = withoutStartAfter(getValues(`${base}.Devices`).filter((device) => device.ID !== target), target)
    if (removed && isGatewayType(removed.Type)) {
      rewriteStoryGateway({ getValues, setValue }, variantIndex, removed.Name, null)
      // Addresses, gateways and routes that named it are cleared; the placeholders of the tasks lose their gateway.
      const tasks = getValues(`Variants.${variantIndex}.Tasks`)
      const rewritten = rewriteGatewayRefs(rest, tasks, removed.Name, null)
      rest = rewritten.devices
      if (rewritten.tasks.some((task, taskIndex) => task !== tasks[taskIndex])) setValue(`Variants.${variantIndex}.Tasks`, rewritten.tasks, { shouldDirty: true, shouldValidate: true })
    }
    setValue(`${base}.Devices`, rest, { shouldDirty: true, shouldValidate: true })
    if (selected === target) setSelected(null)
    if (openNode === target) setOpenNode("")
    setSelectedEdge(null)
    setLinkNodes((nodes) => nodes.filter((key) => key !== target))
    setPendingRemoval(null)
  }

  function confirmEdgeRemoval() {
    if (pendingEdgeRemoval === null) return
    const index = pendingEdgeRemoval
    setValue(`${base}.Connections`, getValues(`${base}.Connections`).filter((_, candidate) => candidate !== index), { shouldDirty: true, shouldValidate: true })
    setSelectedEdge(null)
    setExpandedConnection(null)
    setPendingEdgeRemoval(null)
  }

  const pendingDevice = pendingRemoval ? devices.find((device) => device.ID === pendingRemoval) : undefined
  const pendingGateway = pendingDevice !== undefined && isGatewayType(pendingDevice.Type)
  const opponentHits = pendingDevice ? opponentsNamingDevice({ Opponents: opponents }, pendingDevice.Name) : 0
  const defenderHit = pendingDevice ? defenderNamesDevice(defender, pendingDevice.Name) : false
  const removalTitle = pendingRemoval ? t(pendingGateway ? "ed.c.remove.titleGateway" : "ed.c.remove.titleDevice", { name: nodeName(pendingRemoval) }) : ""
  const removalDescription = pendingRemoval ? [
    t(pendingGateway ? "ed.c.remove.gatewayGone" : "ed.c.remove.deviceGone", { name: nodeName(pendingRemoval) }),
    connectionsOf(pendingRemoval).length ? t("ed.c.remove.withConnections", { n: connectionsOf(pendingRemoval).length }) : t("ed.c.remove.noConnections"),
    ...(() => {
      if (!topology || !pendingDevice) return []
      if (pendingGateway) {
        const story = variantIndex === 0 ? getValues("Narrative.Placeholders") ?? [] : []
        const use = countGatewayRefs(devices, getValues(`Variants.${variantIndex}.Tasks`) ?? [], pendingDevice.Name)
        use.placeholders += story.filter((placeholder) => placeholder.Gateway === pendingDevice.Name).length
        const refs = use.addresses + use.routes
        return refs + use.placeholders > 0 ? [t("ed.c.remove.gatewayCleared", { refs, placeholders: use.placeholders })] : []
      }
      const names = (getValues(`Variants.${variantIndex}.Tasks`) ?? []).filter((task) => (task.Check?.Kind === "state" && task.Check.State.Conditions.some((condition) => condition.DeviceID === pendingRemoval))
        || deliveriesOfTask(topology, task.Key).some((delivery) => delivery.deviceId === pendingRemoval)).map((task) => `«${task.Name}»`)
      return names.length ? [t("ed.c.remove.usedBy", { tasks: names.join(", ") })] : []
    })(),
    ...(opponentHits ? [t("ed.c.remove.opponents", { n: opponentHits })] : []),
    ...(defenderHit ? [t("ed.c.remove.defender")] : []),
  ].join(" ") : ""

  const readOnlyReason = linked ? t("ed.c.panel.linkedReason", { n: baseIndex + 1 }) : t("ed.c.panel.editOff")
  const openIndex = devices.findIndex((device) => device.ID === openNode)

  /** A connection of the chosen kind: on the schema the connect mode starts, in the connections table an empty row opens. */
  function addConnection(kind: "network" | "console") {
    if (activeView === "connections") {
      const current = getValues(`${base}.Connections`)
      setValue(`${base}.Connections`, [...current, { ...(kind === "console" ? { Kind: "console" } : {}), Endpoints: [{ Kind: "device", DeviceID: "", Interface: "" }, { Kind: "device", DeviceID: "", Interface: "" }] }], { shouldDirty: true })
      setExpandedConnection(current.length)
      return
    }
    setView("diagram")
    startConnect(undefined, kind)
  }

  // One "Add" menu for everything that can be added (devices, gateways, a network link, a console cable): the toolbar stays one row.
  const addMenu = !readOnly && (activeView === "diagram" || activeView === "devices" || activeView === "connections") && !connectMode && <DropdownMenu open={addOpen} onOpenChange={setAddOpen}>
    <DropdownMenuTrigger asChild><Button type="button" variant="outline"><Plus aria-hidden="true" className="h-4 w-4" />{t("ed.c.add.menu")}<ChevronDown aria-hidden="true" className="h-4 w-4 opacity-60" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-60">
      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("ed.c.add.devices")}</DropdownMenuLabel>
      {DEVICE_OPTIONS.map((option) => <DropdownMenuItem key={option.type} className="gap-2" onSelect={() => addDevice(option.type)}>
        <TopologyGlyph kind={option.type === "node" ? "host" : option.type === "hub" ? "hub" : "switch"} className="h-5 w-5 shrink-0" />{t(option.label)}
      </DropdownMenuItem>)}
      {GATEWAY_OPTIONS.map((option) => <DropdownMenuItem key={option.type} disabled={gatewayAddBlockedReason !== null} className="gap-2" onSelect={() => addGateway(option.type)}>
        <TopologyGlyph kind={gatewayKindOf(option.type)} className="h-5 w-5 shrink-0" />{t(option.label)}
      </DropdownMenuItem>)}
      {gatewayAddBlockedReason && <p role="note" className="max-w-64 px-2 pb-1.5 pt-1 text-xs leading-5 text-muted-foreground">{gatewayAddBlockedReason}</p>}
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("ed.c.add.connections")}</DropdownMenuLabel>
      <DropdownMenuItem disabled={linkUnavailableReason !== null} className="gap-2" onSelect={() => addConnection("network")}>
        <span className="flex h-5 w-5 shrink-0 items-center justify-center"><CableSwatch /></span>{t("admin.exTopo.addConnection")}
      </DropdownMenuItem>
      {linkUnavailableReason && <p role="note" className="max-w-64 px-2 pb-1.5 pt-1 text-xs leading-5 text-muted-foreground">{linkUnavailableReason}</p>}
      <DropdownMenuItem disabled={consoleUnavailableReason !== null} data-add-console-cable className="gap-2" onSelect={() => addConnection("console")}>
        <span className="flex h-5 w-5 shrink-0 items-center justify-center"><CableSwatch console /></span>{t("ed.c.cable.addShort")}
      </DropdownMenuItem>
      <p role="note" className="max-w-64 px-2 pb-1.5 pt-1 text-xs leading-5 text-muted-foreground">{consoleUnavailableReason ?? t("ed.c.cable.addTip")}</p>
    </DropdownMenuContent>
  </DropdownMenu>

  const toggleFullscreen = () => {
    if (fullscreen) { setFullscreen(false); if (document.fullscreenElement === document.documentElement) void document.exitFullscreen?.().catch(() => {}); return }
    setFullscreen(true)
    void document.documentElement.requestFullscreen?.().catch(() => {})
  }

  const panelOpen = canvasView && (selected !== null || selectedEdge !== null)
  const edgeNames = selectedEdge !== null ? connectionName(selectedEdge) : null

  return <ActionsSlotContext.Provider value={slot}>
    <section data-testid="topology-workspace" className={fullscreen ? "fixed inset-0 z-(--ib-z-canvas) flex h-dvh min-h-0 min-w-0 flex-col bg-background" : "topology-workspace"}>
      {!fullscreen && <ViewToolbar className="topology-subtabs [&>div:first-child]:flex-1" add={undefined}>
        <nav aria-label={t("ed.c.views.aria")} className="topology-views">
          {views.map((item) => <button key={item} type="button" aria-current={activeView === item ? "page" : undefined}
            onClick={() => { cancelConnect(); setExpandedConnection(null); if (fullscreen) toggleFullscreen(); setView(item) }}>{t(`ed.c.views.${item}`)}</button>)}
        </nav>
        {(activeView === "devices" || activeView === "connections" || activeView === "vars") && <FieldHelp text={t(`ed.c.desc.${activeView === "vars" ? "variables" : activeView}`)} />}
        {linked && <span className="text-sm text-muted-foreground">{t("ed.c.views.linkedNote", { n: baseIndex + 1 })}</span>}
        <span className="flex-1" />
        {addMenu}
        <div ref={setSlot} className="flex flex-wrap items-center gap-2" />
        {resources}
        {canvasView && <HoverTooltip text={t("admin.exTopo.expandCanvasTip")}>
          <Button type="button" variant="outline" size="icon" onClick={toggleFullscreen} aria-label={t("admin.exTopo.expandCanvas")} className="h-8 w-8"><Maximize2 aria-hidden="true" className="h-4 w-4" /></Button>
        </HoverTooltip>}
      </ViewToolbar>}
      {usesConsoleLines && activeView !== "vars" && <ConsoleLinesNotice className="mb-2" />}

      {canvasView && <LayoutProblems variantIndex={variantIndex} readOnly={readOnly} />}

      {canvasView && <div data-testid="topology-canvas-layout" className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden xl:flex-row xl:gap-2">
        <div data-testid="topology-canvas-surface" className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card", !fullscreen && "rounded-lg border border-border")}>
          {fullscreen && <div className="topology-float-actions">{addMenu}</div>}
          {connectMode && <div className="topology-connect-hint" role="status">
            <span>{connectKind === "console"
              ? t(linkNodes.length === 0 ? "ed.c.cable.selectFirst" : "ed.c.cable.selectSecond")
              : linkNodes.length === 0 ? t("admin.exTopo.canvasSelectFirst") : t("admin.exTopo.canvasSelectSecond")}</span>
            <Button type="button" variant="outline" onClick={cancelConnect}>{t("admin.exTopo.canvasCancel")}</Button>
          </div>}
          <div className="relative min-h-0 flex-1 overflow-auto ![scrollbar-gutter:auto]">
            {devices.length === 0 && <div className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center"><EmptyState picture="labs" message={t(readOnly ? "admin.exTopo.noDevices" : "ed.c.diagram.empty")} action={!readOnly && <Button type="button" className="pointer-events-auto" onClick={() => addDevice("node")}>{t("ed.c.devices.add")}</Button>} /></div>}
            {diagramTopology && <TopologyDiagram topology={diagramTopology}
              onPositionChange={readOnly ? undefined : (key, position) => visualPatch("positions", key, position)}
              onLabelOffsetChange={readOnly ? undefined : (key, offset) => visualPatch("labelOffsets", key, offset)}
              onPortLabelOffsetChange={readOnly ? undefined : (key, offset) => visualPatch("portLabelOffsets", key, offset)}
              onNodeRename={readOnly ? undefined : renameNode}
              selectedNodes={connectMode ? linkNodes : selected ? [selected] : []} connectionMode={connectMode} unavailableConnectionNodes={unavailableNodes}
              selectedConnectionIndex={selectedEdge} onEdgeSelect={(index) => { setSelectedEdge(index); setSelected(null) }}
              onNodeSelect={selectNode} onNodeSettings={(key) => openEditor(key)}
              nodeSettingsLabel={readOnly ? t("ed.c.panel.view") : t("ed.c.panel.configure")}
              nodeSettingsBlocked={(key) => { const device = devices.find((candidate) => candidate.ID === key); return device && device.Type !== "node" && !isGatewayType(device.Type) ? t("ed.c.panel.noSettings") : null }}
              gatewayAddBlockedReason={gatewayAddBlockedReason}
              onEdgeSettings={(index) => { cancelConnect(); setView("connections"); setExpandedConnection(index) }}
              onEdgeRemove={readOnly ? undefined : setPendingEdgeRemoval} linkUnavailableReason={linkUnavailableReason}
              onNodeRemove={readOnly ? undefined : setPendingRemoval}
              onNodeLinkStart={readOnly ? undefined : (key) => { if (unavailableNodes.includes(key)) return; startConnect(key) }}
              onCanvasSelect={() => { if (!connectMode) { setSelected(null); setSelectedEdge(null) } }}
              onCanvasAddNode={readOnly ? undefined : (kind, position) => kind === "vpn" ? addGateway("vpn_gateway", position) : kind === "internet" ? addGateway("internet_gateway", position) : addDevice(kind, position)}
              onCanvasLinkStart={readOnly ? undefined : () => startConnect()}
              controlsPosition="top-right" arranged={arranged} onPositionsPin={readOnly ? undefined : pinPositions} toolbarExtra={<>
                {!readOnly && devices.length > 0 && <HoverTooltip text={t("ed.c.arrange.action")}>
                  <Button type="button" variant="ghost" size="icon" onClick={() => hasOwnPlaces() ? setConfirmArrange(true) : arrange()} aria-label={t("ed.c.arrange.action")} className="h-8 w-8">
                    <LayoutGrid aria-hidden="true" className="h-4 w-4" />
                  </Button></HoverTooltip>}
                {fullscreen && <HoverTooltip text={t("admin.exTopo.collapseCanvasTip")}>
                  <Button type="button" variant="ghost" size="icon" onClick={toggleFullscreen} aria-label={t("admin.exTopo.collapseCanvas")} className="h-8 w-8">
                    <Minimize2 aria-hidden="true" className="h-4 w-4" />
                  </Button></HoverTooltip>}
              </>} />}
          </div>
        </div>
        {panelOpen && <div className={cn("absolute inset-x-0 bottom-0 z-10 flex max-h-[70%] min-h-0 min-w-0 flex-col xl:relative xl:inset-auto xl:max-h-none xl:flex-none", PANEL_WIDTH)}>
          {selected !== null
            ? <NodePanel key={selected} variantIndex={variantIndex} nodeKey={selected} readOnly={readOnly} readOnlyReason={readOnlyReason} onClose={() => setSelected(null)}
              onConfigure={(nextSection) => openEditor(selected, nextSection ?? "main")} onDelete={() => setPendingRemoval(selected)} />
            : edgeNames && selectedEdge !== null && <SidePanel className="bg-background" title={t("ed.c.edge.title", { n: selectedEdge + 1 })} subtitle={cableWords(selectedEdge)} onClose={() => setSelectedEdge(null)}
              footer={<>
                <Button type="button" variant="outline" onClick={() => { setView("connections"); setExpandedConnection(selectedEdge) }}>{readOnly ? t("ed.c.panel.view") : t("ed.c.panel.configure")}</Button>
                <HoverTooltip text={readOnly ? readOnlyReason : t("ed.c.panel.delete")} describe={readOnly ? "always" : false}>
                  <Button type="button" variant="outline" size="icon" aria-label={t("ed.c.panel.delete")} aria-disabled={readOnly || undefined}
                    className="ib-btn--danger-icon text-muted-foreground hover:border-destructive/40 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                    onClick={() => { if (!readOnly) setPendingEdgeRemoval(selectedEdge) }}><Trash2 aria-hidden="true" className="h-4 w-4" /></Button>
                </HoverTooltip>
              </>}>
              <SummaryList rows={[{ key: "first", label: t("ed.c.edge.first"), value: edgeNames.first }, { key: "second", label: t("ed.c.edge.second"), value: edgeNames.second }]} />
            </SidePanel>}
        </div>}
      </div>}

      {activeView === "devices" && <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DevicesTable variantIndex={variantIndex} readOnly={readOnly} selectedKey={selected} onAdd={() => addDevice("node")}
          onShow={(key) => { setSelected(key); setView("diagram") }} onConfigure={(key) => { setView("diagram"); openEditor(key) }} onRemove={setPendingRemoval} />
      </div>}
      {activeView === "connections" && <ConnectionsTable variantIndex={variantIndex} readOnly={readOnly}
        emptyAction={devices.length < 2
          ? <Button type="button" onClick={() => addDevice("node")}>{t("ed.c.devices.add")}</Button>
          : <Button type="button" onClick={() => { setView("diagram"); startConnect() }}>{t("ed.c.devices.connect")}</Button>} expandedIndex={expandedConnection} onExpand={setExpandedConnection}
        selectedIndex={selectedEdge} onShow={(index) => { setSelectedEdge(index); setSelected(null); setView("diagram") }} />}
      {activeView === "vars" && <VariablesTable variantIndex={variantIndex} disabled={readOnly} onOpenUse={openUse} />}
      {activeView === "defense" && <DefenseView variantIndex={variantIndex} readOnly={readOnly} />}

      {!readOnly && <TopologyConnectionDialog variantIndex={variantIndex} pair={pendingPair} kind={connectKind} onClose={cancelConnect}
        onAdd={(first, second) => {
          setValue(`${base}.Connections`, [...getValues(`${base}.Connections`), { ...(connectKind === "console" ? { Kind: "console" } : {}), Endpoints: [first, second] }], { shouldDirty: true, shouldValidate: true })
          cancelConnect()
        }} />}

      {openNode && openIndex >= 0 && devices[openIndex].Type === "node" && <DeviceDialog variantIndex={variantIndex} deviceIndex={openIndex} section={section} onSection={setSection} onClose={closeEditor}
        readOnly={readOnly} linkedBaseIndex={linked ? baseIndex : undefined} imageEditable={linked && !disabled}
        onOpenVariables={() => { closeEditor(); setView("vars") }} />}
      {openNode && openIndex >= 0 && isGatewayType(devices[openIndex].Type) && <GatewayDialog variantIndex={variantIndex} deviceIndex={openIndex} disabled={readOnly} onClose={closeEditor} />}

      <ConfirmDialog open={pendingRemoval !== null} onCancel={() => setPendingRemoval(null)} tone="danger" title={removalTitle} description={removalDescription}
        cancelLabel={t("admin.exTopo.canvasCancel")} confirmLabel={pendingGateway ? t("ed.c.remove.gateway") : t("admin.exTopo.removeDevice")}
        busyLabel={t("ed.c.remove.busy")} onConfirm={confirmRemoval} />
      <ConfirmDialog open={confirmArrange} onCancel={() => setConfirmArrange(false)} tone="danger" title={t("ed.c.arrange.title")}
        description={t("ed.c.arrange.description")} confirmLabel={t("ed.c.arrange.confirm")} onConfirm={arrange} />
      <ConfirmDialog open={pendingEdgeRemoval !== null} onCancel={() => setPendingEdgeRemoval(null)} tone="danger" title={t("admin.exTopo.removeConnectionTitle")}
        description={pendingEdgeRemoval !== null ? t("admin.exTopo.removeConnectionConfirm", connectionName(pendingEdgeRemoval)) : undefined}
        cancelLabel={t("admin.exTopo.canvasCancel")} confirmLabel={t("admin.exTopo.removeConnection")} onConfirm={confirmEdgeRemoval} />
    </section>
  </ActionsSlotContext.Provider>
}

