"use client"

import {NumberField} from "@ui/controls/number-field"
import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import * as PopoverPrimitive from "@radix-ui/react-popover"
import { Cable, ChevronDown, Globe, Maximize, Pencil, Settings2, Trash2, TriangleAlert, ZoomIn, ZoomOut } from "lucide-react"
import { cn } from "@/utils/cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { MAX_DEVICE_NAME_LEN, type TopologyFormValues } from "@/lib/exerciseSchemas"
import { gatewayKindOf, isGatewayType } from "@/lib/gatewayTypes"
import { shortForwardingPort } from "@/lib/topologyPorts"
import { autoLayout, nameHalfWidth, NODE_NAME_DROP, placeBeside, type LayoutNode } from "@/lib/topologyLayout"
import { topologyIconFor, type TopologyIconKey } from "@/lib/topologyIcons"
import { fitViewport, initialTopologyViewport, pointInWorld, TOPOLOGY_VIEWPORT_DEFAULT, zoomViewportAt, type TopologyViewport } from "@/lib/topologyViewport"
import { TopologyGlyph, type TopologyGlyphKind } from "./TopologyGlyph"
import { TopologyContextMenu, type TopologyMenuEntry } from "./TopologyContextMenu"

/**
 * TopologyDiagram — topology canvas. Positions are stored in VisualRender while
 * the device/connection form remains the authoritative topology model.
 *
 * Form values are the source of truth. Automatic positions follow the cables
 * (lib/topologyLayout); stored positions override them. No external graph
 * library or second topology model.
 */

/** The stage of a node in a running lab (the test lab view): shown as an outline and a mark with a title, so it reads without colour. */
export type TopologyNodeStatus = "pending" | "starting" | "initializing" | "ready" | "failed"
/** How a node looks in a running lab: waiting is faded on a dashed pad, starting half faded, a failed one in the danger colour. */
const STATUS_GLYPH: Record<TopologyNodeStatus, string> = { pending: "text-foreground opacity-40", starting: "text-foreground opacity-60", initializing: "text-foreground opacity-60", ready: "text-foreground", failed: "text-destructive" }

type NodeKind = "device" | "forwarding" | "vpn" | "internet"
type DiagramNode = { key: string; label: string; kind: NodeKind; icon?: TopologyIconKey; external?: boolean }
/** console: a console cable (its own cable type: dashed, the console colour, outside the lab networks); bend: how far it bows away from a parallel link. */
type DiagramEdge = { key: string; index: number; a: string; b: string; labelA: string; labelB: string; console: boolean; bend: number }
/** The line state of a console cable in a running lab: down draws it in the warning colour; label is the state said in words. */
export type TopologyEdgeStatus = { up: boolean; label: string }
type Point = { x: number; y: number }
type DiagramHint = { text: string; left: number; top: number; below: boolean }
type AddNodeKind = "node" | "unmanaged-switch" | "hub" | "vpn" | "internet"
type Context = ({ kind: "node"; key: string } | { kind: "edge"; index: number } | { kind: "canvas"; position: Point })
  & { x: number; y: number; trigger: HTMLElement | SVGElement | null }

const DEFAULT_SIZE = { width: 960, height: 560 }
const ICON_SIZE = 56
const GLYPH_SIZE = 38
const GLYPH_UNIT = GLYPH_SIZE / 24
/** Half sizes of each drawing on the 24-unit grid: where a link ends and what the selection outlines. */
const extent = (halfX: number, halfY: number, radius?: number) => ({ halfX: halfX * GLYPH_UNIT, halfY: halfY * GLYPH_UNIT, ...(radius ? { radius: radius * GLYPH_UNIT } : {}) })
const GLYPH_BOUNDS: Record<TopologyGlyphKind, { halfX: number; halfY: number; radius?: number }> = {
  router: extent(10, 10, 10), switch: extent(10, 10), "switch-l3": extent(10.5, 10.5), hub: extent(10, 7.5), wifi: extent(8, 9), proxy: extent(10, 8), internet: extent(10.5, 7),
  host: extent(7, 9.5), vm: extent(10, 10), web: extent(9.5, 8.5), mail: extent(9.5, 7), dns: extent(11, 7), database: extent(8, 9.5), files: extent(9, 8), dc: extent(9.5, 8),
  workstation: extent(9.5, 8.5), laptop: extent(10, 7.5), phone: extent(5.5, 9.5), printer: extent(9, 9),
  firewall: extent(9.5, 8), vpn: extent(8, 10), ids: extent(10, 6.5), ips: extent(8.5, 10), siem: extent(10, 9), attacker: extent(10.5, 10.5),
  camera: extent(8, 8.5), plc: extent(11, 8),
}
/** The shield of the VPN pictogram on its 24-unit grid. */
const SHIELD_PATH = "M12 2.5 20 5.5v5.5c0 5-3.2 8.3-8 10.5-4.8-2.2-8-5.5-8-10.5V5.5Z"
const OUTLINE_GAP = 4
const LABEL_GAP = NODE_NAME_DROP - ICON_SIZE / 2
const PORT_LABEL_DISTANCE = 32
const PORT_LABEL_SIDE_GAP = -9

function isMenuKey(event: { key: string; shiftKey: boolean }): boolean {
  return event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")
}

function storedPosition(visual: Record<string, unknown> | null, key: string, width: number, height: number): Point | null {
  const positions = visual?.positions
  if (!positions || typeof positions !== "object" || Array.isArray(positions)) return null
  const candidate = (positions as Record<string, unknown>)[key]
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null
  const { x, y } = candidate as Record<string, unknown>
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y)
    ? { x: x * width, y: y * height } : null
}

/** The least size the canvas of kept automatic places had (VisualRender.canvas); zero when nothing was kept. */
function storedCanvas(visual: Record<string, unknown> | null): { width: number; height: number } {
  const { width, height } = (visual?.canvas ?? {}) as Record<string, unknown>
  return { width: typeof width === "number" && Number.isFinite(width) ? width : 0, height: typeof height === "number" && Number.isFinite(height) ? height : 0 }
}

function storedLabelOffset(visual: Record<string, unknown> | null, key: string): Point {
  const offsets = visual?.labelOffsets
  if (!offsets || typeof offsets !== "object" || Array.isArray(offsets)) return { x: 0, y: 0 }
  const candidate = (offsets as Record<string, unknown>)[key]
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return { x: 0, y: 0 }
  const { x, y } = candidate as Record<string, unknown>
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y)
    ? { x, y } : { x: 0, y: 0 }
}

function portLabelKey(nodeKey: string, port: string): string {
  return JSON.stringify([nodeKey, port])
}

function storedPortLabelOffset(visual: Record<string, unknown> | null, key: string): Point {
  const offsets = visual?.portLabelOffsets
  if (!offsets || typeof offsets !== "object" || Array.isArray(offsets)) return { x: 0, y: 0 }
  const candidate = (offsets as Record<string, unknown>)[key]
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return { x: 0, y: 0 }
  const { x, y } = candidate as Record<string, unknown>
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y)
    ? { x, y } : { x: 0, y: 0 }
}

/** The least height of a canvas with stored positions: they are fractions of it, so it follows the devices, not the cables. */
function minimumCanvasHeight(nodes: DiagramNode[], width: number): number {
  const hasGateway = nodes.some((node) => node.kind === "vpn" || node.kind === "internet")
  const forwardingRows = Math.ceil(nodes.filter((node) => node.kind === "forwarding").length / 4)
  const containerRows = Math.ceil(nodes.filter((node) => node.kind === "device").length / (width < 800 ? 4 : 5))
  const forwardingStart = hasGateway ? 260 : 120
  const containerStart = forwardingRows ? forwardingStart + (forwardingRows - 1) * 105 + 155 : hasGateway ? 260 : 120
  const lastRowY = containerRows ? containerStart + (containerRows - 1) * 105
    : forwardingRows ? forwardingStart + (forwardingRows - 1) * 105 : 105
  return Math.max(DEFAULT_SIZE.height, lastRowY + 100)
}

function glyphForNode(node: DiagramNode | undefined): TopologyGlyphKind {
  return node?.kind === "vpn" || node?.kind === "internet" ? node.kind : node?.icon ?? "host"
}

function edgePort(from: Point, to: Point, glyph: TopologyGlyphKind): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (!dx && !dy) return from
  const bounds = GLYPH_BOUNDS[glyph]
  const scale = bounds.radius
    ? bounds.radius / Math.hypot(dx, dy)
    : Math.min(bounds.halfX / (Math.abs(dx) || 1), bounds.halfY / (Math.abs(dy) || 1))
  return { x: Number((from.x + dx * scale).toFixed(2)), y: Number((from.y + dy * scale).toFixed(2)) }
}

function portLabelAxis(own: Point, other: Point): Point {
  const dx = other.x - own.x
  const dy = other.y - own.y
  const length = Math.hypot(dx, dy)
  return length ? { x: dx / length, y: dy / length } : { x: 1, y: 0 }
}

type LabelBox = { x: number; y: number; halfWidth: number; halfHeight: number }

/** Where a node's name sits (centre and half size), so default port labels can keep clear of it. */
function nodeNameBox(node: DiagramNode | undefined, point: Point, offset: Point): LabelBox {
  return { x: point.x + offset.x, y: point.y + ICON_SIZE / 2 + LABEL_GAP + offset.y - 5,
    halfWidth: nameHalfWidth(node?.label ?? ""), halfHeight: 11 }
}

function portLabelPosition(own: Point, other: Point, offset: Point, avoid?: LabelBox): Point {
  const axis = portLabelAxis(own, other)
  const normal = { x: -axis.y, y: axis.x }
  const aside = PORT_LABEL_SIDE_GAP + offset.y
  const at = (along: number) => ({ x: own.x + axis.x * along + normal.x * aside, y: own.y + axis.y * along + normal.y * aside })
  let along = PORT_LABEL_DISTANCE + offset.x
  let label = at(along)
  // A label the author has not moved slides further along its link until it clears the node's name.
  if (avoid && offset.x === 0 && offset.y === 0) {
    for (let step = 0; step < 6 && Math.abs(label.x - avoid.x) < avoid.halfWidth + 14 && Math.abs(label.y - avoid.y) < avoid.halfHeight + 7; step += 1) {
      along += 10
      label = at(along)
    }
  }
  return label
}

export function TopologyDiagram({ topology, onPositionChange, onPositionsPin, arranged, onNodeSelect, onNodeSettings, onNodeLinkStart, onNodeRemove,
  onCanvasAddNode, onCanvasLinkStart, onCanvasSelect, onEdgeSelect, onEdgeSettings, onEdgeRemove, edgeStatus, linkUnavailableReason = null, gatewayAddBlockedReason = null, onLabelOffsetChange, onPortLabelOffsetChange, onNodeRename, onNodeRenameStart, selectedNodes = [], selectedConnectionIndex = null,
  unavailableConnectionNodes = [], connectionMode = false, toolbarExtra, controlsPosition = "bottom-right", nodeSettingsLabel, nodeSettingsBlocked, nodeStatus, minPortLabelScale }: {
  topology: TopologyFormValues
  onPositionChange?: (key: string, position: Point) => void
  /** Keeps the automatic places (fractions, by node key) of the others when one device is placed by hand. */
  onPositionsPin?: (positions: Record<string, Point>, canvas: { width: number; height: number }) => void
  /** Changes when the schema was arranged again: the view fits it, whatever the zoom was. */
  arranged?: number
  onLabelOffsetChange?: (key: string, offset: Point) => void
  onPortLabelOffsetChange?: (key: string, offset: Point) => void
  onNodeRename?: (key: string, name: string) => string | null
  onNodeRenameStart?: () => void
  onNodeSelect?: (key: string) => void
  onNodeSettings?: (key: string) => void
  onNodeLinkStart?: (key: string) => void
  onNodeRemove?: (key: string) => void
  onCanvasAddNode?: (kind: AddNodeKind, position: Point) => void
  onCanvasLinkStart?: () => void
  onCanvasSelect?: () => void
  onEdgeSelect?: (index: number) => void
  onEdgeSettings?: (index: number) => void
  onEdgeRemove?: (index: number) => void
  /** The line state of console cables in a running lab, by connection index (the test lab view). */
  edgeStatus?: Record<number, TopologyEdgeStatus | undefined>
  /** Why a new connection cannot start now (fewer than two nodes with free ports); null when it can. */
  linkUnavailableReason?: string | null
  /** Why another gateway cannot be added (the platform limit); the canvas menu entries are disabled with it. */
  gatewayAddBlockedReason?: string | null
  selectedNodes?: string[]
  selectedConnectionIndex?: number | null
  unavailableConnectionNodes?: string[]
  connectionMode?: boolean
  /** More buttons at the end of the canvas toolbar. */
  toolbarExtra?: ReactNode
  /** Where the zoom panel stands in the canvas: the test view keeps the bottom right, the editor puts it at the top right. */
  controlsPosition?: "bottom-right" | "top-right"
  /** The text of the settings item of the node menu (the settings, or a view when nothing can be changed). */
  nodeSettingsLabel?: string
  /** Why a node has no settings (a switch, a hub); the menu item stays, disabled with this reason. */
  nodeSettingsBlocked?: (nodeKey: string) => string | null
  /** The stage of each node (by node key); a node with a status gets a coloured outline and a mark with a title. */
  nodeStatus?: Record<string, TopologyNodeStatus | undefined>
  /** Port labels are not drawn while the zoom is below this scale (the editor keeps its own dimming rule). */
  minPortLabelScale?: number
}) {
  const t = useT()
  const [drag, setDrag] = useState<
    | { kind: "node"; key: string; point: Point; start: Point; moved: boolean }
    | { kind: "label"; key: string; offset: Point; initial: Point; start: Point; moved: boolean }
    | { kind: "port-label"; key: string; offset: Point; initial: Point; start: Point; axis: Point; moved: boolean }
    | null
  >(null)
  const [editingLabel, setEditingLabel] = useState<{ key: string; draft: string; error: string } | null>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const [context, setContext] = useState<Context | null>(null)
  const [hint, setHint] = useState<DiagramHint | null>(null)
  const [size, setSize] = useState(DEFAULT_SIZE)
  const [measured, setMeasured] = useState(false)
  const [viewport, setViewport] = useState<TopologyViewport>(TOPOLOGY_VIEWPORT_DEFAULT)
  const viewportTouched = useRef(false)
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
  const [zoomDraft, setZoomDraft] = useState("100")
  const [pan, setPan] = useState<{ start: Point; initial: TopologyViewport; moved: boolean; captured: boolean } | null>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const spaceHeld = useRef(false)
  // Touch points on the canvas; two of them pinch-zoom the view toward their midpoint (and pan with it).
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<{ distance: number; mid: Point; initial: TopologyViewport } | null>(null)
  const pointerInside = useRef(false)
  // The visible box (screen space of the svg). The world (W × H, node positions are fractions of it) may be larger
  // than the box; the view moves over it by the viewport transform, never by scrolling the canvas element.
  const VW = size.width
  const VH = size.height
  const ignoreClick = useRef(false)
  const clipPrefix = useId().replaceAll(":", "")
  const controlsHelpId = useId()
  const editingLabelKey = editingLabel?.key
  useEffect(() => {
    if (!editingLabelKey) return
    renameInputRef.current?.focus()
    renameInputRef.current?.select()
  }, [editingLabelKey])

  function beginNodeRename(node: DiagramNode) {
    if (!onNodeRename) return
    onNodeRenameStart?.()
    setHint(null)
    setEditingLabel({ key: node.key, draft: node.label, error: "" })
  }

  function commitNodeRename() {
    if (!editingLabel || !onNodeRename) return
    const error = onNodeRename(editingLabel.key, editingLabel.draft)
    if (error) setEditingLabel({ ...editingLabel, error })
    else setEditingLabel(null)
  }
  useLayoutEffect(() => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (rect && rect.width > 0 && rect.height > 0) {
      setSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      setMeasured(true)
    }
  }, [])
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const width = Math.round(entry.contentRect.width)
      const height = Math.round(entry.contentRect.height)
      if (width > 0 && height > 0) {
        setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height })
        setMeasured(true)
      }
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.key !== " ") return
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || target?.matches?.("input, textarea, select, button")) return
      spaceHeld.current = true
      if (pointerInside.current) event.preventDefault()
    }
    const onUp = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") spaceHeld.current = false
    }
    const onBlur = () => { spaceHeld.current = false }
    document.addEventListener("keydown", onDown)
    document.addEventListener("keyup", onUp)
    window.addEventListener("blur", onBlur)
    return () => {
      document.removeEventListener("keydown", onDown)
      document.removeEventListener("keyup", onUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [])
  const closeContext = useCallback(() => setContext(null), [])
  const outlineClass = (key: string) => selectedNodes.includes(key) ? "stroke-primary" : "stroke-transparent group-hover:stroke-primary/60 group-focus-visible:stroke-primary"
  const { nodes, edges } = useMemo(() => {
    const nodes: DiagramNode[] = topology.Devices.map((d, index) => ({
      key: d.ID,
      label: d.Name || t("admin.exTopo.unnamedDeviceN", { n: index + 1 }),
      kind: isGatewayType(d.Type) ? gatewayKindOf(d.Type) : d.Type === "unmanaged-switch" || d.Type === "hub" ? "forwarding" : "device",
      icon: topologyIconFor(d, topology.VisualRender),
      external: d.Access.some((entry) => entry.Kind === "http"),
    }))

    const known = new Set(nodes.map((n) => n.key))
    const edges: DiagramEdge[] = []
    topology.Connections.forEach((c, i) => {
      const [a, b] = c.Endpoints
      if (!a || !b) return
      const keyA = a.DeviceID
      const keyB = b.DeviceID
      if (!known.has(keyA) || !known.has(keyB)) return // unresolvable endpoint — skip
      edges.push({ key: `e${i}`, index: i, a: keyA, b: keyB, labelA: a.Interface, labelB: b.Interface, console: c.Kind === "console", bend: 0 })
    })
    // A console cable beside a network link (or another cable) of the same two devices bows out, so both stay visible.
    const pair = (edge: DiagramEdge) => [edge.a, edge.b].sort().join("\u0000")
    const seen = new Map<string, number>()
    for (const edge of edges) {
      const count = seen.get(pair(edge)) ?? 0
      seen.set(pair(edge), count + 1)
      if (count > 0) edge.bend = (count % 2 === 1 ? 1 : -1) * Math.ceil(count / 2) * 26 * (edge.a < edge.b ? 1 : -1)
    }
    return { nodes, edges }
  }, [topology, t])

  const cables = useMemo(() => edges.map(({ a, b, console }) => ({ a, b, console })), [edges])
  const layoutNodes = useMemo(() => nodes.map(({ key, label, kind }): LayoutNode => ({ key, label, kind: kind === "vpn" || kind === "internet" ? "gateway" : kind })), [nodes])
  const auto = useMemo(() => autoLayout(layoutNodes, cables), [layoutNodes, cables])
  const hasStored = nodes.some((node) => storedPosition(topology.VisualRender, node.key, 1, 1))
  // The least size of the canvas: what the automatic picture takes, or what it took when its places were kept
  // (VisualRender.canvas). A smaller box pans and fits the picture, it never squeezes it.
  const kept = storedCanvas(topology.VisualRender)
  const least = hasStored ? kept : { width: auto.width, height: auto.height }
  const W = Math.max(size.width, 680, least.width)
  /** The height of the canvas with stored positions whose picture takes at least this much. */
  const storedHeight = (atLeast: number) => Math.max(size.height, minimumCanvasHeight(nodes, W), atLeast)
  const H = hasStored ? storedHeight(kept.height) : Math.max(size.height, DEFAULT_SIZE.height, auto.height)
  const pos = useMemo(() => {
    const stored = new Map<string, Point>()
    for (const node of nodes) {
      const point = storedPosition(topology.VisualRender, node.key, W, H)
      if (point) stored.set(node.key, point)
    }
    if (stored.size) return placeBeside(layoutNodes, cables, stored, W)
    const dx = (W - auto.width) / 2
    return new Map([...auto.points].map(([key, point]) => [key, { x: point.x + dx, y: point.y }]))
  }, [nodes, layoutNodes, cables, auto, topology.VisualRender, W, H])
  const nodeByKey = useMemo(() => new Map(nodes.map((node) => [node.key, node])), [nodes])
  if (drag?.kind === "node") pos.set(drag.key, drag.point)

  const fitContentPoints = useCallback((): Point[] => {
    const bounds: Point[] = []
    const addBox = (x: number, y: number, halfWidth: number, halfHeight: number) => {
      bounds.push({ x: x - halfWidth, y: y - halfHeight }, { x: x + halfWidth, y: y + halfHeight })
    }
    for (const node of nodes) {
      const point = pos.get(node.key)!
      const glyph = GLYPH_BOUNDS[glyphForNode(node)]
      addBox(point.x, point.y, glyph.halfX + 4, glyph.halfY + 4)
      const offset = storedLabelOffset(topology.VisualRender, node.key)
      const labelX = point.x + offset.x
      const labelY = point.y + ICON_SIZE / 2 + LABEL_GAP + offset.y
      addBox(labelX, labelY - 5, nameHalfWidth(node.label), 11)
    }
    for (const edge of edges) {
      const a = pos.get(edge.a)!
      const b = pos.get(edge.b)!
      const start = edgePort(a, b, glyphForNode(nodeByKey.get(edge.a)))
      const end = edgePort(b, a, glyphForNode(nodeByKey.get(edge.b)))
      for (const [port, nodeKey, own, other] of [[edge.labelA, edge.a, start, end], [edge.labelB, edge.b, end, start]] as const) {
        if (!port) continue
        const key = portLabelKey(nodeKey, port)
        const offset = storedPortLabelOffset(topology.VisualRender, key)
        const text = shortForwardingPort(port)
        const label = portLabelPosition(own, other, offset, nodeNameBox(nodeByKey.get(nodeKey), pos.get(nodeKey)!, storedLabelOffset(topology.VisualRender, nodeKey)))
        addBox(label.x, label.y, Math.max(12, text.length * 3.2 + 3), 10)
      }
    }
    return bounds
  }, [nodes, pos, edges, nodeByKey, topology.VisualRender])

  useLayoutEffect(() => { viewportTouched.current = false }, [arranged])

  useLayoutEffect(() => {
    if (!measured || viewportTouched.current) return
    setViewport(initialTopologyViewport(fitContentPoints(), Math.min(W, size.width), Math.min(H, size.height)))
  }, [measured, size.width, size.height, W, H, fitContentPoints, arranged])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      // Ctrl also covers trackpad pinch gestures; Meta supports the macOS shortcut. A plain wheel or a two-finger
      // trackpad scroll pans the view.
      event.preventDefault()
      viewportTouched.current = true
      // A zoom or a scroll of the canvas closes an open context menu.
      setContext(null)
      if (!event.ctrlKey && !event.metaKey) {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? VH : 1
        const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit
        const dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit
        setViewport((current) => ({ ...current, tx: current.tx - dx, ty: current.ty - dy }))
        return
      }
      const rect = svg.getBoundingClientRect()
      const anchor = { x: ((event.clientX - rect.left) / (rect.width || VW)) * VW,
        y: ((event.clientY - rect.top) / (rect.height || VH)) * VH }
      setViewport((current) => zoomViewportAt(current, current.scale * Math.exp(-event.deltaY * 0.0015), anchor))
    }
    svg.addEventListener("wheel", onWheel, { passive: false })
    return () => svg.removeEventListener("wheel", onWheel)
  }, [VW, VH])

  function canvasPoint(clientX: number, clientY: number, svg: SVGSVGElement): Point {
    const rect = svg.getBoundingClientRect()
    return { x: ((clientX - rect.left) / (rect.width || VW)) * VW,
      y: ((clientY - rect.top) / (rect.height || VH)) * VH }
  }

  function pointerPoint(event: PointerEvent<SVGSVGElement>): Point {
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return drag?.kind === "node" ? drag.point : { x: W / 2, y: H / 2 }
    return pointInWorld(canvasPoint(event.clientX, event.clientY, event.currentTarget), viewport)
  }

  function touchPinch(svg: SVGSVGElement): { distance: number; mid: Point } | null {
    const [a, b] = [...touches.current.values()]
    if (!a || !b) return null
    const pa = canvasPoint(a.x, a.y, svg)
    const pb = canvasPoint(b.x, b.y, svg)
    return { distance: Math.hypot(pa.x - pb.x, pa.y - pb.y), mid: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 } }
  }

  function endTouch(pointerId: number) {
    touches.current.delete(pointerId)
    if (touches.current.size < 2) pinch.current = null
  }

  function beginPan(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return
    setHint(null)
    setPan({ start: { x: event.clientX, y: event.clientY }, initial: viewport, moved: false, captured: false })
  }

  function setZoomPercent(percent: number) {
    if (!Number.isFinite(percent) || percent <= 0) return
    viewportTouched.current = true
    const anchor = { x: Math.min(W, size.width) / 2, y: Math.min(H, size.height) / 2 }
    setViewport((current) => zoomViewportAt(current, percent / 100, anchor))
    setZoomMenuOpen(false)
  }

  function suppressDragClick() {
    ignoreClick.current = true
    setTimeout(() => { ignoreClick.current = false }, 0)
  }

  /** A point as it is stored: fractions of the canvas, of the given height. */
  function fraction(point: Point, height = H): Point {
    return { x: Number((point.x / W).toFixed(4)), y: Number((point.y / height).toFixed(4)) }
  }

  /** Before one device is placed by hand, the automatic places of the others are kept, so none of them jumps. */
  function pinOthers(key?: string): number {
    const free = nodes.filter((node) => node.key !== key && !storedPosition(topology.VisualRender, node.key, 1, 1))
    if (!free.length || !onPositionsPin) return H
    const canvas = { width: Math.max(least.width, auto.width), height: Math.max(kept.height, auto.height) }
    const height = storedHeight(canvas.height)
    onPositionsPin(Object.fromEntries(free.map((node) => [node.key, fraction(pos.get(node.key)!, height)])), canvas)
    return height
  }

  function commitPosition(key: string, point: Point) {
    if (!onPositionChange) return
    const height = pinOthers(key)
    onPositionChange(key, fraction(point, height))
  }

  function commitLabelOffset(key: string, offset: Point) {
    onLabelOffsetChange?.(key, { x: Number(offset.x.toFixed(4)), y: Number(offset.y.toFixed(4)) })
  }

  function commitPortLabelOffset(key: string, offset: Point) {
    onPortLabelOffsetChange?.(key, { x: Number(offset.x.toFixed(4)), y: Number(offset.y.toFixed(4)) })
  }

  function contextEntries(menu: Context): TopologyMenuEntry[] {
    if (menu.kind === "node") {
      const noPort = unavailableConnectionNodes.includes(menu.key)
      return [
        ...(onNodeSettings ? [{ kind: "item", key: "settings", label: nodeSettingsLabel ?? t("admin.exTopo.configure"), icon: <Settings2 className="h-5 w-5 shrink-0 p-0.5" />,
          disabled: !!nodeSettingsBlocked?.(menu.key), reason: nodeSettingsBlocked?.(menu.key) ?? undefined, onSelect: () => onNodeSettings(menu.key) }] as const : []),
        ...(onNodeLinkStart ? [{ kind: "item", key: "link", label: t("ed.c.diagram.connect"), icon: <Cable className="h-5 w-5 shrink-0 p-0.5" />,
          disabled: noPort || !!linkUnavailableReason, reason: noPort ? t("admin.exTopo.noFreePort") : linkUnavailableReason ?? undefined,
          onSelect: () => onNodeLinkStart(menu.key) }] as const : []),
        ...(onNodeRemove ? [{ kind: "item", key: "remove", label: t("admin.exTopo.removeDevice"), icon: <Trash2 className="h-5 w-5 shrink-0 p-0.5" />, danger: true, separated: !!(onNodeSettings || onNodeLinkStart),
          onSelect: () => onNodeRemove(menu.key) }] as const : []),
      ]
    }
    if (menu.kind === "edge") {
      return [
        ...(onEdgeSettings ? [{ kind: "item", key: "settings", label: t("admin.exTopo.configure"), icon: <Settings2 className="h-5 w-5 shrink-0 p-0.5" />, onSelect: () => onEdgeSettings(menu.index) }] as const : []),
        ...(onEdgeRemove ? [{ kind: "item", key: "remove", label: t("admin.exTopo.removeConnection"), icon: <Trash2 className="h-5 w-5 shrink-0 p-0.5" />, danger: true, separated: !!onEdgeSettings,
          onSelect: () => onEdgeRemove(menu.index) }] as const : []),
      ]
    }
    const addNode = onCanvasAddNode
    return [
      ...(addNode ? [
        { kind: "label", key: "add-label", label: t("admin.exTopo.addDevice") } as const,
        ...(([
          ["node", "admin.exTopo.type.container", "host"], ["unmanaged-switch", "admin.exTopo.type.switch", "switch"],
          ["hub", "admin.exTopo.type.hub", "hub"], ["vpn", "admin.exTopo.vpn", "vpn"], ["internet", "admin.exTopo.internet", "internet"],
        ] as const).map(([kind, label, glyph]) => ({ kind: "item", key: kind, label: t(label),
          icon: <TopologyGlyph kind={glyph} className="h-5 w-5 shrink-0" />,
          disabled: (kind === "vpn" || kind === "internet") && !!gatewayAddBlockedReason, reason: (kind === "vpn" || kind === "internet") ? gatewayAddBlockedReason ?? undefined : undefined,
          onSelect: () => addNode(kind, fraction({ x: menu.position.x * W, y: menu.position.y * H }, pinOthers())) }) as const)),
      ] : []),
      ...(onCanvasLinkStart ? [{ kind: "item", key: "link", label: t("admin.exTopo.addConnection"), icon: <Cable className="h-5 w-5 shrink-0 p-0.5" />, separated: !!addNode,
        disabled: !!linkUnavailableReason, reason: linkUnavailableReason ?? undefined, onSelect: onCanvasLinkStart }] as const : []),
    ]
  }

  function showHint(element: Element, text: string) {
    const rect = element.getBoundingClientRect()
    const below = rect.top < 56
    setHint({ text, left: Math.max(152, Math.min(window.innerWidth - 152, rect.left + rect.width / 2)),
      top: below ? rect.bottom + 7 : rect.top - 7, below })
  }

  return (
    <div className="relative h-full min-w-0 bg-card">
    <div ref={viewportRef} className="h-full min-w-0 overflow-hidden">
    <svg
      ref={svgRef}
      viewBox={`0 0 ${VW} ${VH}`}
      role="group"
      aria-label={t("admin.exTopo.diagram")}
      aria-describedby={controlsHelpId}
      className={`block h-full w-full touch-none select-none ${pan ? "cursor-grabbing" : "cursor-grab"}`}
      onPointerEnter={() => { pointerInside.current = true }}
      onPointerLeave={() => { pointerInside.current = false }}
      onPointerDownCapture={(event) => {
        if (event.pointerType === "touch") {
          touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
          const start = touches.current.size === 2 ? touchPinch(event.currentTarget) : null
          if (start) {
            // A second finger turns the gesture into a pinch: no node drag, no pan, no click.
            event.stopPropagation()
            pinch.current = { ...start, initial: viewport }
            if (pan?.moved || drag?.moved) suppressDragClick()
            setPan(null); setDrag(null)
            return
          }
        }
        if (!spaceHeld.current || event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        beginPan(event)
      }}
      onPointerDown={(event) => {
        if ((event.target as Element).hasAttribute("data-canvas-background")) beginPan(event)
      }}
      onClickCapture={(event) => {
        if (!ignoreClick.current) return
        event.stopPropagation()
        ignoreClick.current = false
      }}
      onContextMenu={(event) => {
        if (!onCanvasAddNode && !onCanvasLinkStart) return
        event.preventDefault()
        const position = pointInWorld(canvasPoint(event.clientX, event.clientY, event.currentTarget), viewport)
        setHint(null)
        setContext({ kind: "canvas", x: event.clientX, y: event.clientY, trigger: null,
          position: fraction(position) })
      }}
      onPointerMove={(event) => {
        if (event.pointerType === "touch" && touches.current.has(event.pointerId)) touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pinch.current) {
          const now = touchPinch(event.currentTarget)
          if (!now || pinch.current.distance <= 0) return
          viewportTouched.current = true
          const { initial, distance, mid } = pinch.current
          const zoomed = zoomViewportAt(initial, initial.scale * now.distance / distance, mid)
          setViewport({ ...zoomed, tx: zoomed.tx + now.mid.x - mid.x, ty: zoomed.ty + now.mid.y - mid.y })
          return
        }
        if (pan) {
          const dx = event.clientX - pan.start.x
          const dy = event.clientY - pan.start.y
          if (!pan.moved && Math.hypot(dx, dy) < 5) return
          viewportTouched.current = true
          const rect = event.currentTarget.getBoundingClientRect()
          setViewport({ ...pan.initial, tx: pan.initial.tx + dx * VW / (rect.width || VW),
            ty: pan.initial.ty + dy * VH / (rect.height || VH) })
          if (!pan.captured) event.currentTarget.setPointerCapture?.(event.pointerId)
          setPan({ ...pan, moved: true, captured: true })
          return
        }
        if (!drag) return
        if (!drag.moved && Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 5) return
        viewportTouched.current = true
        if (drag.kind === "node") setDrag({ ...drag, point: pointerPoint(event), moved: true })
        else {
          const rect = event.currentTarget.getBoundingClientRect()
          const dx = (event.clientX - drag.start.x) * VW / (rect.width || VW) / viewport.scale
          const dy = (event.clientY - drag.start.y) * VH / (rect.height || VH) / viewport.scale
          setDrag({ ...drag, offset: drag.kind === "label"
            ? { x: drag.initial.x + dx, y: drag.initial.y + dy }
            : { x: drag.initial.x + dx * drag.axis.x + dy * drag.axis.y,
              y: drag.initial.y - dx * drag.axis.y + dy * drag.axis.x }, moved: true })
        }
      }}
      onPointerUp={(event) => {
        if (pinch.current) { endTouch(event.pointerId); suppressDragClick(); return }
        endTouch(event.pointerId)
        if (pan) {
          if (pan.moved) suppressDragClick()
          setPan(null)
          return
        }
        if (drag?.moved) {
          // A drag may not produce a click on every browser. Never swallow a
          // later, intentional selection if the synthetic click is absent.
          suppressDragClick()
          if (drag.kind === "node") commitPosition(drag.key, drag.point)
          else if (drag.kind === "label") commitLabelOffset(drag.key, drag.offset)
          else commitPortLabelOffset(drag.key, drag.offset)
        }
        setDrag(null)
      }}
      onPointerCancel={(event) => { endTouch(event.pointerId); setPan(null); setDrag(null) }}
    >
      <defs>
        <pattern id={`${clipPrefix}-grid`} width="10" height="10" patternUnits="userSpaceOnUse"
          patternTransform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}><circle cx="1" cy="1" r="0.9" className="fill-muted-foreground/30" /></pattern>
      </defs>
      <rect data-canvas-background width={VW} height={VH} fill={`url(#${clipPrefix}-grid)`} onClick={onCanvasSelect} />
      <g data-viewport-content transform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}>
      {/* Edges — drawn under the nodes */}
      {edges.map((edge) => {
        const nameA = nodeByKey.get(edge.a)?.label ?? edge.a
        const nameB = nodeByKey.get(edge.b)?.label ?? edge.b
        const pa = pos.get(edge.a)!
        const pb = pos.get(edge.b)!
        const start = edgePort(pa, pb, glyphForNode(nodeByKey.get(edge.a)))
        const end = edgePort(pb, pa, glyphForNode(nodeByKey.get(edge.b)))
        const portLabelClass = edges.length > 4 && selectedConnectionIndex !== edge.index
          ? "fill-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          : "fill-foreground"
        const renderPortLabel = (port: string, nodeKey: string, own: Point, other: Point) => {
          if (!port || (minPortLabelScale !== undefined && viewport.scale < minPortLabelScale)) return null
          const key = portLabelKey(nodeKey, port)
          const offset = drag?.kind === "port-label" && drag.key === key
            ? drag.offset : storedPortLabelOffset(topology.VisualRender, key)
          const label = portLabelPosition(own, other, offset, nodeNameBox(nodeByKey.get(nodeKey), pos.get(nodeKey)!, storedLabelOffset(topology.VisualRender, nodeKey)))
          return <text data-port-label data-port-label-key={key}
            x={label.x}
            y={label.y}
            className={`${portLabelClass} select-none ${pan || (drag?.kind === "port-label" && drag.key === key) ? "cursor-grabbing" : onPortLabelOffsetChange ? "cursor-grab touch-none" : ""}`}
            style={{ userSelect: "none" }} fontSize={12} textAnchor="middle"
            paintOrder="stroke" stroke="var(--background)" strokeWidth={3}
            role={onPortLabelOffsetChange ? "button" : undefined} tabIndex={onPortLabelOffsetChange ? 0 : undefined}
            aria-label={onPortLabelOffsetChange ? t("admin.exTopo.movePortLabelOf", { port: shortForwardingPort(port) }) : undefined}
            onPointerDown={(event) => {
              if (!onPortLabelOffsetChange || event.button !== 0) return
              event.preventDefault()
              event.stopPropagation()
              setHint(null)
              const initial = storedPortLabelOffset(topology.VisualRender, key)
              setDrag({ kind: "port-label", key, initial, offset: initial, axis: portLabelAxis(own, other),
                start: { x: event.clientX, y: event.clientY }, moved: false })
              event.currentTarget.setPointerCapture?.(event.pointerId)
            }}
            onKeyDown={(event) => {
              if (!onPortLabelOffsetChange) return
              const delta = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key]
              if (!delta) return
              event.preventDefault()
              event.stopPropagation()
              const axis = portLabelAxis(own, other)
              commitPortLabelOffset(key, { x: offset.x + delta[0] * axis.x + delta[1] * axis.y,
                y: offset.y - delta[0] * axis.y + delta[1] * axis.x })
            }}>{shortForwardingPort(port)}</text>
        }
        // A bowed line: the control point stands off the middle of the straight one, across it.
        const dx = end.x - start.x
        const dy = end.y - start.y
        const length = Math.hypot(dx, dy) || 1
        const control = { x: (start.x + end.x) / 2 - (dy / length) * edge.bend * 2, y: (start.y + end.y) / 2 + (dx / length) * edge.bend * 2 }
        const d = edge.bend ? `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}` : `M ${start.x} ${start.y} L ${end.x} ${end.y}`
        const status = edge.console ? edgeStatus?.[edge.index] : undefined
        const kindWord = edge.console ? t("ed.c.diagram.consoleCable") : ""
        const hintText = `${kindWord ? `${kindWord}\n` : ""}${nameA}: ${edge.labelA || "—"} — ${nameB}: ${edge.labelB || "—"}${status ? `\n${status.label}` : ""}`
        const strokeClass = selectedConnectionIndex === edge.index ? "fill-none stroke-primary"
          : edge.console ? (status && !status.up ? "fill-none stroke-[var(--ib-warn)]" : "fill-none stroke-[var(--ib-console)] group-hover:stroke-primary group-focus-visible:stroke-primary")
            : "fill-none stroke-muted-foreground/70 group-hover:stroke-primary group-focus-visible:stroke-primary"
        return (
          <g key={edge.key} role={onEdgeSelect ? "button" : undefined} tabIndex={onEdgeSelect ? 0 : undefined} data-edge-kind={edge.console ? "console" : "network"}
            data-line={status ? (status.up ? "up" : "down") : undefined}
            aria-label={onEdgeSelect ? `${kindWord ? `${kindWord}: ` : ""}${nameA} — ${nameB}` : undefined}
            onClick={() => onEdgeSelect?.(edge.index)}
            onMouseEnter={(event) => showHint(event.currentTarget, hintText)}
            onMouseLeave={() => setHint(null)}
            onFocus={(event) => showHint(event.currentTarget, hintText)}
            onBlur={() => setHint(null)}
            onContextMenu={(event) => {
              if (!onEdgeSettings && !onEdgeRemove) return
              event.preventDefault()
              event.stopPropagation()
              setHint(null)
              onEdgeSelect?.(edge.index)
              setContext({ kind: "edge", index: edge.index, x: event.clientX, y: event.clientY, trigger: event.currentTarget })
            }}
            onKeyDown={(event) => {
              if ((onEdgeSettings || onEdgeRemove) && isMenuKey(event)) {
                event.preventDefault()
                setHint(null)
                const rect = event.currentTarget.getBoundingClientRect()
                setContext({ kind: "edge", index: edge.index, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, trigger: event.currentTarget })
                return
              }
              if (onEdgeRemove && (event.key === "Delete" || event.key === "Backspace")) { event.preventDefault(); onEdgeRemove(edge.index); return }
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onEdgeSelect?.(edge.index) }
            }}
            className={onEdgeSelect ? "group cursor-pointer focus:outline-none" : undefined}>
            {onEdgeSelect && <path data-edge-hit={edge.key} d={d}
              fill="none" stroke="transparent" strokeWidth={16} pointerEvents="stroke" />}
            {status && <title>{`${kindWord}: ${status.label}`}</title>}
            <path data-edge={edge.key} d={d} className={strokeClass}
              strokeWidth={selectedConnectionIndex === edge.index ? 3 : 2} strokeDasharray={edge.console ? "7 4" : undefined} strokeLinecap={edge.console ? "round" : undefined} />
            {status && !status.up && (() => {
              // A line that is down is said by a mark, not by colour alone: a warning sign at the middle of the cable.
              const mid = edge.bend ? { x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x, y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y } : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
              return <g data-line-mark role="img" aria-label={status.label}>
                <circle cx={mid.x} cy={mid.y} r={9} className="fill-background stroke-[var(--ib-warn)]" strokeWidth={1.5} />
                <TriangleAlert aria-hidden="true" x={mid.x - 6} y={mid.y - 6.5} width={12} height={12} className="text-[var(--ib-warn)]" />
              </g>
            })()}
            {renderPortLabel(edge.labelA, edge.a, start, end)}
            {renderPortLabel(edge.labelB, edge.b, end, start)}
          </g>
        )
      })}

      {/* Nodes */}
      {nodes.map((node) => {
        const p = pos.get(node.key)!
        const glyph = glyphForNode(node)
        const glyphBounds = GLYPH_BOUNDS[glyph]
        const offset = drag?.kind === "label" && drag.key === node.key
          ? drag.offset : storedLabelOffset(topology.VisualRender, node.key)
        const labelX = p.x + offset.x
        const labelY = p.y + ICON_SIZE / 2 + LABEL_GAP + offset.y
        return (
          <g key={node.key} data-testid={`node-${node.key}`}
            role={onPositionChange || onNodeSelect ? "button" : undefined}
            aria-label={onPositionChange || onNodeSelect ? node.label : undefined}
            aria-disabled={connectionMode && unavailableConnectionNodes.includes(node.key) ? true : undefined}
            aria-description={connectionMode && unavailableConnectionNodes.includes(node.key) ? t("admin.exTopo.noFreePort") : undefined}
            tabIndex={onPositionChange || onNodeSelect ? 0 : undefined}
            className={`group focus:outline-none ${pan || (drag?.kind === "node" && drag.key === node.key) ? "cursor-grabbing" : connectionMode && unavailableConnectionNodes.includes(node.key) ? "opacity-45 cursor-not-allowed" : onPositionChange ? "cursor-grab touch-none" : onNodeSelect || onNodeSettings ? "cursor-pointer" : ""}`}
            onMouseLeave={() => setHint(null)}
            onBlur={() => setHint(null)}
            onPointerDown={(event) => {
              if (!onPositionChange || event.button !== 0) return
              setHint(null)
              const point = pos.get(node.key)!
              setDrag({ kind: "node", key: node.key, point, start: { x: event.clientX, y: event.clientY }, moved: false })
              // Capture on this node, not the SVG root: otherwise the browser
              // retargets the subsequent click to the canvas and selection fails.
              event.currentTarget.setPointerCapture?.(event.pointerId)
            }}
            onClick={() => {
              if (ignoreClick.current) { ignoreClick.current = false; return }
              if (connectionMode && unavailableConnectionNodes.includes(node.key)) return
              onNodeSelect?.(node.key)
            }}
            onContextMenu={(event) => {
              if (!onNodeSettings && !onNodeLinkStart && !onNodeRemove) return
              event.preventDefault()
              event.stopPropagation()
              setHint(null)
              setContext({ kind: "node", key: node.key, x: event.clientX, y: event.clientY, trigger: event.currentTarget })
            }}
            onDoubleClick={() => { setHint(null); if (!nodeSettingsBlocked?.(node.key)) onNodeSettings?.(node.key) }}
            onKeyDown={(event) => {
              if ((onNodeSettings || onNodeLinkStart || onNodeRemove) && isMenuKey(event)) {
                event.preventDefault()
                setHint(null)
                const rect = event.currentTarget.getBoundingClientRect()
                setContext({ kind: "node", key: node.key, x: rect.left, y: rect.bottom, trigger: event.currentTarget })
                return
              }
              if (onNodeRemove && (event.key === "Delete" || event.key === "Backspace")) { event.preventDefault(); onNodeRemove(node.key); return }
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!connectionMode || !unavailableConnectionNodes.includes(node.key)) onNodeSelect?.(node.key); return }
              if (!onPositionChange) return
              const delta = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key]
              if (!delta) return
              event.preventDefault()
              commitPosition(node.key, { x: p.x + delta[0], y: p.y + delta[1] })
            }}>
            <TopologyGlyph kind={glyph} x={p.x - GLYPH_SIZE / 2} y={p.y - GLYPH_SIZE / 2} width={GLYPH_SIZE} height={GLYPH_SIZE} className={nodeStatus?.[node.key] ? STATUS_GLYPH[nodeStatus[node.key]!] : "text-foreground"} />
            {node.external && <g data-external-badge role="img" aria-label={t("admin.exTopo.externalAccess")} className="text-foreground">
              <title>{t("admin.exTopo.externalAccess")}</title>
              <circle cx={p.x + GLYPH_SIZE / 2 - 2} cy={p.y - GLYPH_SIZE / 2 + 2} r={8} className="fill-background stroke-border" />
              <Globe aria-hidden="true" x={p.x + GLYPH_SIZE / 2 - 8} y={p.y - GLYPH_SIZE / 2 - 4} width={12} height={12} />
            </g>}
            <rect data-icon-hitbox x={p.x - ICON_SIZE / 2} y={p.y - ICON_SIZE / 2} width={ICON_SIZE} height={ICON_SIZE}
              fill="transparent" className="stroke-transparent" />
            {glyph === "vpn"
              // The shield is not a rectangle: its outline is the same shield, stood off the pictogram by a few pixels.
              ? <path data-selection-outline d={SHIELD_PATH} fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" className={outlineClass(node.key)}
                  transform={`translate(${p.x} ${p.y}) scale(${(8 * GLYPH_UNIT + OUTLINE_GAP) / 8} ${(10 * GLYPH_UNIT + OUTLINE_GAP) / 10}) translate(-12 -12)`} />
              : glyphBounds.radius
              ? <circle data-selection-outline cx={p.x} cy={p.y} r={glyphBounds.radius + 2} fill="none" strokeWidth={1.5}
                  pointerEvents="none" className={outlineClass(node.key)} />
              : <rect data-selection-outline x={p.x - glyphBounds.halfX - 2} y={p.y - glyphBounds.halfY - 2}
                  width={(glyphBounds.halfX + 2) * 2} height={(glyphBounds.halfY + 2) * 2} rx={3} fill="none" strokeWidth={1.5}
                  pointerEvents="none" className={outlineClass(node.key)} />}
            {nodeStatus?.[node.key] && <StatusMark status={nodeStatus[node.key]!} x={p.x} y={p.y} />}
            {editingLabel?.key === node.key ? <foreignObject data-node-rename
              x={Math.max(8, Math.min(W - 248, labelX - 120))} y={labelY - 22} width={240} height={editingLabel.error ? 64 : 40}
              onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}>
              <div className="rounded-md border border-border bg-background p-1">
                <Input ref={renameInputRef} aria-label={t("admin.exTopo.deviceName")} aria-invalid={!!editingLabel.error} aria-describedby={editingLabel.error ? `topology-node-${node.key}-error` : undefined}
                  value={editingLabel.draft} maxLength={node.kind !== "forwarding" ? MAX_DEVICE_NAME_LEN : undefined} className="h-8"
                  onChange={(event) => setEditingLabel({ ...editingLabel, draft: event.target.value, error: "" })}
                  onBlur={commitNodeRename}
                  onKeyDown={(event) => {
                    event.stopPropagation()
                    if (event.key === "Enter") { event.preventDefault(); commitNodeRename() }
                    if (event.key === "Escape") { event.preventDefault(); setEditingLabel(null) }
                  }} />
                {editingLabel.error && <p id={`topology-node-${node.key}-error`} role="alert" className="text-xs text-destructive">{editingLabel.error}</p>}
              </div>
            </foreignObject> : <g className="group/label"
              onMouseEnter={(event) => { if (!onNodeRename) return; event.stopPropagation(); showHint(event.currentTarget, t("admin.exTopo.renameOnDoubleClick")) }}
              onMouseLeave={() => setHint(null)}
              onFocus={(event) => { if (!onNodeRename) return; event.stopPropagation(); showHint(event.currentTarget, t("admin.exTopo.renameOnDoubleClick")) }}
              onBlur={() => setHint(null)}>
            <text
              data-node-label
              x={labelX}
              y={labelY}
              className={`fill-foreground select-none ${pan || (drag?.kind === "label" && drag.key === node.key) ? "cursor-grabbing" : onLabelOffsetChange ? "cursor-grab touch-none" : ""}`}
              style={{ userSelect: "none" }}
              fontSize={12}
              fontWeight={500}
              textAnchor="middle"
              paintOrder="stroke" stroke="var(--background)" strokeWidth={4}
              role={onLabelOffsetChange || onNodeRename ? "button" : undefined}
              tabIndex={onLabelOffsetChange || onNodeRename ? 0 : undefined}
              aria-label={onLabelOffsetChange ? t("admin.exTopo.moveLabelOf", { name: node.label }) : undefined}
              aria-description={onNodeRename ? t("admin.exTopo.renameDevice") : undefined}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); beginNodeRename(node) }}
              onPointerDown={(event) => {
                if (!onLabelOffsetChange || event.button !== 0) return
                event.preventDefault()
                event.stopPropagation()
                setHint(null)
                const initial = storedLabelOffset(topology.VisualRender, node.key)
                setDrag({ kind: "label", key: node.key, initial, offset: initial,
                  start: { x: event.clientX, y: event.clientY }, moved: false })
                event.currentTarget.setPointerCapture?.(event.pointerId)
              }}
              onKeyDown={(event) => {
                if (onNodeRename && (event.key === "Enter" || event.key === "F2")) {
                  event.preventDefault()
                  event.stopPropagation()
                  beginNodeRename(node)
                  return
                }
                if (!onLabelOffsetChange) return
                const delta = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key]
                if (!delta) return
                event.preventDefault()
                event.stopPropagation()
                commitLabelOffset(node.key, { x: offset.x + delta[0], y: offset.y + delta[1] })
              }}
            >
              {node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label}
            </text>
            {onNodeRename && <Pencil aria-hidden="true" x={labelX + nameHalfWidth(node.label) + 4}
              y={labelY - 12} width={12} height={12}
              className="pointer-events-none text-muted-foreground opacity-0 transition-opacity group-hover/label:opacity-100 group-focus-within/label:opacity-100" />}
            </g>}
          </g>
        )
      })}
      </g>
    </svg>
    </div>
    {edges.some((edge) => edge.console) && <div data-topology-legend role="note" aria-label={t("ed.c.diagram.legend")}
      className={cn("pointer-events-none absolute left-3 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border bg-background/95 px-2.5 py-1.5 text-xs text-muted-foreground", controlsPosition === "top-right" ? "bottom-3" : "top-3")}>
      <span className="flex items-center gap-1.5"><svg aria-hidden="true" width="24" height="8"><line x1="1" y1="4" x2="23" y2="4" className="stroke-muted-foreground/70" strokeWidth={2} /></svg>{t("ed.c.diagram.legendNetwork")}</span>
      <span className="flex items-center gap-1.5"><svg aria-hidden="true" width="24" height="8"><line x1="1" y1="4" x2="23" y2="4" className="stroke-[var(--ib-console)]" strokeWidth={2} strokeDasharray="7 4" strokeLinecap="round" /></svg>{t("ed.c.diagram.consoleCable")}</span>
    </div>}
    <div className={cn("topology-zoom absolute right-3 z-10 flex items-center gap-1 rounded-md border border-border bg-card p-1", controlsPosition === "top-right" ? "top-3" : "bottom-3")} aria-describedby={controlsHelpId}>
      <HoverTooltip text={t("admin.exTopo.zoomOutTip")}><Button type="button" variant="ghost" size="icon" className="h-8 w-8"
        aria-label={t("admin.exTopo.zoomOut")} onClick={() => { viewportTouched.current = true; setViewport((current) => zoomViewportAt(current, current.scale / 1.25,
          { x: Math.min(W, size.width) / 2, y: Math.min(H, size.height) / 2 })) }}><ZoomOut className="h-4 w-4" /></Button></HoverTooltip>
      <PopoverPrimitive.Root open={zoomMenuOpen} onOpenChange={(open) => {
        setZoomMenuOpen(open)
        if (open) setZoomDraft(String(Math.round(viewport.scale * 100)))
      }}>
        <PopoverPrimitive.Trigger asChild><Button type="button" variant="ghost"
          aria-label={t("admin.exTopo.zoomLevel")} className="h-8 gap-0.5 px-1.5 text-xs tabular-nums">
          {Math.round(viewport.scale * 100)}%<ChevronDown className="h-3 w-3" />
        </Button></PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal><PopoverPrimitive.Content align="center" sideOffset={6}
          className="z-(--ib-z-popover) w-44 rounded-md border border-border bg-popover p-2">
          <div className="grid grid-cols-2 gap-1">
            {[50, 75, 100, 125, 150, 200, 250].map((percent) => <Button key={percent} type="button" variant="ghost"
              className="justify-start px-2 tabular-nums" onClick={() => setZoomPercent(percent)}>{percent}%</Button>)}
          </div>
          <form method="post" className="mt-2 flex gap-1 border-t border-border pt-2" onSubmit={(event) => { event.preventDefault(); setZoomPercent(Number(zoomDraft)) }}>
            <NumberField min={50} max={250} step={1} aria-label={t("admin.exTopo.zoomCustom")}
              value={zoomDraft} onChange={(event) => setZoomDraft(event.target.value)} className="h-8 min-w-0 flex-1 px-2 text-xs" />
            <Button type="submit" className="h-8 px-2 text-xs">{t("admin.exTopo.zoomApply")}</Button>
          </form>
        </PopoverPrimitive.Content></PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      <HoverTooltip text={t("admin.exTopo.zoomInTip")}><Button type="button" variant="ghost" size="icon" className="h-8 w-8"
        aria-label={t("admin.exTopo.zoomIn")} onClick={() => { viewportTouched.current = true; setViewport((current) => zoomViewportAt(current, current.scale * 1.25,
          { x: Math.min(W, size.width) / 2, y: Math.min(H, size.height) / 2 })) }}><ZoomIn className="h-4 w-4" /></Button></HoverTooltip>
      <HoverTooltip text={t("admin.exTopo.fitCanvasTip")}><Button type="button" variant="ghost" size="icon" className="h-8 w-8"
        aria-label={t("admin.exTopo.fitCanvas")} onClick={() => { viewportTouched.current = true; setViewport(fitViewport(fitContentPoints(), Math.min(W, size.width), Math.min(H, size.height))) }}>
        <Maximize className="h-4 w-4" /></Button></HoverTooltip>
      {toolbarExtra}
    </div>
    <p id={controlsHelpId} className="sr-only">{t("admin.exTopo.canvasControlsHelp")}</p>
    {context && <TopologyContextMenu x={context.x} y={context.y} entries={contextEntries(context)} onClose={closeContext}
      returnFocus={context.trigger}
      label={t(context.kind === "node" ? "admin.exTopo.deviceSettings" : context.kind === "edge" ? "admin.exTopo.connectionMenu" : "admin.exTopo.diagram")} />}
    {hint && createPortal(<div role="tooltip" className="pointer-events-none fixed z-(--ib-z-tooltip) max-w-72 whitespace-pre-line rounded-md border border-border bg-popover px-2.5 py-2 text-xs font-normal leading-relaxed text-popover-foreground"
      style={{ left: hint.left, top: hint.top, transform: `translate(-50%, ${hint.below ? "0" : "-100%"})` }}>{hint.text}</div>, document.body)}
    </div>
  )
}

/** A small mark at the node's corner: an icon per stage and a title, never colour alone. */
function StatusMark({ status, x, y }: { status: TopologyNodeStatus; x: number; y: number }) {
  const t = useT()
  const label = t(`ed.c.diagram.status.${status}`)
  const half = GLYPH_SIZE / 2
  const bar = (from: number, to: number, className: string) => <line x1={x + from} x2={x + to} y1={y + half + 3} y2={y + half + 3} strokeWidth={3} strokeLinecap="round" className={className} />
  return <g data-node-status={status} role="img" aria-label={label} pointerEvents="none">
    <title>{label}</title>
    {status === "ready" && bar(-9, 9, "stroke-[var(--ib-ok)]")}
    {(status === "starting" || status === "initializing") && <>{bar(-9, 9, "stroke-border")}{bar(-9, -1, "stroke-[var(--ib-ok)] motion-safe:animate-pulse")}</>}
    {status === "pending" && <rect x={x - half - 3} y={y - half - 3} width={GLYPH_SIZE + 6} height={GLYPH_SIZE + 6} rx={9} fill="none" strokeDasharray="3 3" className="stroke-muted-foreground" />}
    {status === "failed" && <><circle cx={x + half - 2} cy={y - half + 2} r={7} className="fill-destructive" /><text x={x + half - 2} y={y - half + 5.5} textAnchor="middle" fontSize={10} fontWeight={700} className="fill-background">!</text></>}
  </g>
}
