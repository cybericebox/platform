/**
 * topologyLayout.ts — where the devices of a schema stand when nobody placed them.
 *
 * Pure and deterministic: the result depends only on the devices (in their order) and the cables.
 * Each network is a group (the switch or hub with its machines below and its gateway above), groups
 * stand side by side, a machine or a router in several networks stands between them, devices on a
 * console cable stand beside each other and devices without cables close the picture.
 * All numbers are canvas pixels of the diagram.
 */

export type LayoutNode = { key: string; label: string; kind: "device" | "forwarding" | "gateway" }
export type LayoutEdge = { a: string; b: string; console: boolean }
export type LayoutPoint = { x: number; y: number }
export type AutoLayout = { points: Map<string, LayoutPoint>; width: number; height: number }

/** Where the name of a node stands under its icon. */
export const NODE_NAME_DROP = 45

const MIN_WIDTH = 680
/** Separate parts of a schema wrap to a new band past this width. */
const WRAP_WIDTH = 960
const MARGIN_X = 70
const MARGIN_TOP = 105
const MARGIN_BOTTOM = 100
/** From a node to the nodes one step below: room for the name and both port labels of the cable. */
const LEVEL = 140
/** Between rows of machines of one network. */
const GRID_ROW = 100
const MIN_CELL = 104
const BLOCK_GAP = 28
const PART_GAP = 56
/** The box of a node around its centre: the icon above, the name below. */
const BOX_TOP = 24
const BOX_BOTTOM = 53
const CLEARANCE = 8

/** Half the width of a node's name as drawn (cut at 20 characters). */
export function nameHalfWidth(label: string): number {
  return Math.max(16, Math.min(label.length, 20) * 3.8 + 3)
}

const halfWidth = (node: LayoutNode) => Math.max(28, nameHalfWidth(node.label))
const cellOf = (nodes: LayoutNode[]) => Math.max(MIN_CELL, ...nodes.map((node) => halfWidth(node) * 2 + 16))

export function nodesOverlap(a: LayoutNode, pa: LayoutPoint, b: LayoutNode, pb: LayoutPoint): boolean {
  return Math.abs(pa.x - pb.x) < halfWidth(a) + halfWidth(b) + CLEARANCE && Math.abs(pa.y - pb.y) < BOX_TOP + BOX_BOTTOM + CLEARANCE
}

type Graph = { nodes: LayoutNode[]; byKey: Map<string, LayoutNode>; net: Map<string, string[]>; con: Map<string, string[]> }

function graphOf(nodes: LayoutNode[], edges: LayoutEdge[]): Graph {
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  const net = new Map<string, string[]>(nodes.map((node) => [node.key, []]))
  const con = new Map<string, string[]>(nodes.map((node) => [node.key, []]))
  for (const { a, b, console } of edges) {
    if (a === b || !byKey.has(a) || !byKey.has(b)) continue
    const map = console ? con : net
    if (!map.get(a)!.includes(b)) map.get(a)!.push(b)
    if (!map.get(b)!.includes(a)) map.get(b)!.push(a)
  }
  return { nodes, byKey, net, con }
}

/** The free point nearest to the preferred ones: they are tried first, then ever wider rings around the first. */
function freePoint(node: LayoutNode, preferred: LayoutPoint[], taken: Map<string, LayoutPoint>, byKey: Map<string, LayoutNode>,
  inside: (point: LayoutPoint) => boolean = () => true): LayoutPoint {
  const free = (point: LayoutPoint) => inside(point) && [...taken].every(([key, other]) => !nodesOverlap(node, point, byKey.get(key)!, other))
  const first = preferred.find(free)
  if (first) return first
  const origin = preferred[0]
  for (let ring = 1; ring < 200; ring += 1) {
    const around: LayoutPoint[] = []
    for (let dx = -ring; dx <= ring; dx += 1) for (let dy = -ring; dy <= ring; dy += 1) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) around.push({ x: origin.x + dx * 40, y: origin.y + dy * 40 })
    }
    // Nearest first; at the same distance below before above and right before left.
    around.sort((a, b) => Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y) || b.y - a.y || b.x - a.x)
    const found = around.find(free)
    if (found) return found
  }
  return origin
}

function distances(from: string, links: Map<string, string[]>): Map<string, number> {
  const seen = new Map([[from, 0]])
  for (const key of seen.keys()) for (const next of links.get(key)!) if (!seen.has(next)) seen.set(next, seen.get(key)! + 1)
  return seen
}

type TreeChild = { key: string; drop: number }
type Block = { width: number; anchor: number; places: [string, number, number][] }

/** Devices joined by a console cable stand next to each other in a row of machines. */
function besideCables(keys: string[], con: Map<string, string[]>): string[] {
  const rest = new Set(keys)
  const ordered: string[] = []
  const take = (key: string) => {
    if (!rest.delete(key)) return
    ordered.push(key)
    con.get(key)!.forEach(take)
  }
  keys.forEach(take)
  return ordered
}

/** The machines of one network: a row, or staggered rows so the cables of the lower ones pass between the upper ones. */
function machineBlock(keys: string[], graph: Graph): Block {
  const ordered = besideCables(keys, graph.con)
  const cell = cellOf(ordered.map((key) => graph.byKey.get(key)!))
  const columns = ordered.length <= 4 ? ordered.length : Math.min(5, Math.ceil(Math.sqrt(ordered.length * 2)))
  const rows = Math.ceil(ordered.length / columns)
  const width = columns * cell + (rows > 1 ? cell / 2 : 0)
  const places = ordered.map((key, index): [string, number, number] => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, ordered.length - row * columns)
    const start = (width - inRow * cell) / 2 + (rows > 1 ? (row % 2 ? cell / 4 : -cell / 4) : 0)
    return [key, start + (index % columns + 0.5) * cell, row * GRID_ROW]
  })
  return { width, anchor: width / 2, places }
}

/** One connected part of the schema as a tree from its middle: networks side by side under what joins them. */
function partBlock(keys: string[], links: Map<string, string[]>, graph: Graph): Block {
  const order = new Map(graph.nodes.map((node, index) => [node.key, index]))
  const inner = keys.filter((key) => links.get(key)!.length > 1)
  const reach = (key: string) => Math.max(...distances(key, links).values())
  const forwarding = (key: string) => graph.byKey.get(key)!.kind === "forwarding" ? 1 : 0
  const root = [...(inner.length ? inner : keys)].sort((a, b) => reach(a) - reach(b) || links.get(b)!.length - links.get(a)!.length
    // A switch with a single machine is the network, the machine hangs below it.
    || (inner.length ? forwarding(a) - forwarding(b) : forwarding(b) - forwarding(a)) || order.get(a)! - order.get(b)!)[0]

  const depth = distances(root, links)
  const parent = new Map<string, string>()
  const children = new Map<string, TreeChild[]>(keys.map((key) => [key, []]))
  for (const key of depth.keys()) for (const next of links.get(key)!) {
    if (next === root || parent.has(next) || depth.get(next) !== depth.get(key)! + 1) continue
    parent.set(next, key)
    children.get(key)!.push({ key: next, drop: 1 })
  }

  // A second device that joins two networks stands between them, on their level, not under one of them.
  const path = (key: string): string[] => key === root ? [root] : [...path(parent.get(key)!), key]
  const between: { at: string; key: string; left: string; right: string }[] = []
  for (const key of depth.keys()) {
    if (key === root || graph.byKey.get(key)!.kind === "forwarding" || children.get(key)!.length) continue
    const networks = links.get(key)!.filter((next) => graph.byKey.get(next)!.kind === "forwarding" && depth.get(next)! < depth.get(key)!
      || graph.byKey.get(next)!.kind === "forwarding" && depth.get(next) === depth.get(key))
    if (networks.length < 2) continue
    const [first, second] = [path(networks[0]), path(networks[1])]
    let split = 0
    while (split < first.length && first[split] === second[split]) split += 1
    if (split >= first.length || split >= second.length) continue
    const at = first[split - 1]
    const drop = Math.max(1, depth.get(networks[0])! - depth.get(at)!)
    children.set(parent.get(key)!, children.get(parent.get(key)!)!.filter((child) => child.key !== key))
    between.push({ at, key, left: first[split], right: second[split] })
    children.get(at)!.push({ key, drop })
  }

  const rows: string[][] = []

  const build = (key: string): Block => {
    const own = children.get(key)!
    const bridges = between.filter((bridge) => bridge.at === key)
    const bridged = new Set(bridges.map((bridge) => bridge.key))
    const branches = own.filter((child) => !bridged.has(child.key) && children.get(child.key)!.length).map((child) => child.key)
    const machines = own.filter((child) => !bridged.has(child.key) && !children.get(child.key)!.length).map((child) => child.key)
    const columns: { drop: number; block: Block; key?: string }[] = branches.map((child) => ({ drop: 1, block: build(child), key: child }))
    if (machines.length) {
      const block = machineBlock(machines, graph)
      if (block.places.every((place) => place[2] === 0)) rows.push(block.places.map((place) => place[0]))
      columns.splice(Math.ceil(columns.length / 2), 0, { drop: 1, block })
    }
    for (const bridge of bridges) {
      const node = graph.byKey.get(bridge.key)!
      const width = cellOf([node])
      const column = { drop: own.find((child) => child.key === bridge.key)!.drop, block: { width, anchor: width / 2, places: [[bridge.key, width / 2, 0]] as [string, number, number][] }, key: bridge.key }
      const left = columns.findIndex((candidate) => candidate.key === bridge.left)
      const right = columns.findIndex((candidate) => candidate.key === bridge.right)
      if (left < 0 || right < 0) { columns.push(column); continue }
      const [moved] = columns.splice(right, 1)
      const at = columns.findIndex((candidate) => candidate.key === bridge.left)
      columns.splice(at + 1, 0, column, moved)
    }
    const self = graph.byKey.get(key)!
    if (!columns.length) {
      const width = cellOf([self])
      return { width, anchor: width / 2, places: [[key, width / 2, 0]] }
    }
    const places: Block["places"] = []
    const anchors: number[] = []
    let x = 0
    for (const column of columns) {
      for (const [child, dx, dy] of column.block.places) places.push([child, x + dx, dy + column.drop * LEVEL])
      anchors.push(x + column.block.anchor)
      x += column.block.width + BLOCK_GAP
    }
    let width = x - BLOCK_GAP
    let anchor = (anchors[0] + anchors[anchors.length - 1]) / 2
    // A parent wider than all below it keeps its own room.
    const own2 = cellOf([self])
    if (width < own2) {
      const shift = (own2 - width) / 2
      for (const place of places) place[1] += shift
      anchor += shift
      width = own2
    }
    places.push([key, anchor, 0])
    return { width, anchor, places }
  }
  const block = build(root)

  // A machine with a cable to a device outside its row takes the end of the row on that side, so the cable
  // does not run through its neighbours.
  const at = new Map(block.places.map((place) => [place[0], place]))
  for (const row of rows) {
    const slots = row.map((key) => at.get(key)![1]).sort((a, b) => a - b)
    const middle = (slots[0] + slots[slots.length - 1]) / 2
    const pull = (key: string) => {
      const outside = [...graph.net.get(key)!, ...graph.con.get(key)!].filter((other) => at.has(other) && !row.includes(other)
        && other !== parent.get(key) && graph.byKey.get(other)!.kind !== "gateway")
      return outside.length ? outside.reduce((sum, other) => sum + at.get(other)![1], 0) / outside.length : middle
    }
    const pulls = new Map(row.map((key) => [key, pull(key)]))
    ;[...row].sort((a, b) => pulls.get(a)! - pulls.get(b)!).forEach((key, index) => { at.get(key)![1] = slots[index] })
  }
  return block
}

/** The layout of a schema where nothing is placed by hand. */
export function autoLayout(nodes: LayoutNode[], edges: LayoutEdge[]): AutoLayout {
  const graph = graphOf(nodes, edges)
  const { byKey, net, con } = graph

  // Gateways and console-only devices are not part of the tree: they are set beside what they are plugged into.
  const above = new Map<string, string>()
  const beside = new Map<string, string>()
  for (const node of nodes) {
    const linked = net.get(node.key)!
    if (node.kind === "gateway" && linked.length === 1 && byKey.get(linked[0])!.kind !== "gateway") above.set(node.key, linked[0])
  }
  for (const node of nodes) {
    if (net.get(node.key)!.length) continue
    const partner = con.get(node.key)!.find((key) => net.get(key)!.length && !above.has(key))
    if (partner) beside.set(node.key, partner)
  }
  const links = new Map<string, string[]>()
  for (const node of nodes) {
    if (above.has(node.key) || beside.has(node.key)) continue
    const tree = net.get(node.key)!.length ? net.get(node.key)! : con.get(node.key)!.filter((key) => !net.get(key)!.length)
    links.set(node.key, tree.filter((key) => !above.has(key) && !beside.has(key)))
  }

  const points = new Map<string, LayoutPoint>()
  const done = new Set<string>()
  const lonely: string[] = []
  const parts: { block: Block; keys: string[] }[] = []
  for (const node of nodes) {
    if (!links.has(node.key) || done.has(node.key)) continue
    const keys = [...distances(node.key, links).keys()]
    keys.forEach((key) => done.add(key))
    // A network of one switch with only a gateway on it is still a network; a single bare device is not.
    if (keys.length === 1 && !net.get(node.key)!.length && !con.get(node.key)!.length) lonely.push(node.key)
    else parts.push({ keys, block: partBlock(keys, links, graph) })
  }

  let x = 0
  let top = 0
  let bandBottom = 0
  for (const { block } of parts) {
    if (x > 0 && x + block.width > WRAP_WIDTH - 2 * MARGIN_X) { x = 0; top = bandBottom + LEVEL + BOX_BOTTOM }
    for (const [key, dx, dy] of block.places) {
      points.set(key, { x: x + dx, y: top + dy })
      bandBottom = Math.max(bandBottom, top + dy)
    }
    x += block.width + PART_GAP
  }

  for (const [key, anchor] of beside) {
    const at = points.get(anchor)
    if (!at) continue
    const gap = halfWidth(byKey.get(key)!) + halfWidth(byKey.get(anchor)!) + 48
    points.set(key, freePoint(byKey.get(key)!, [{ x: at.x + gap, y: at.y }, { x: at.x - gap, y: at.y }, { x: at.x, y: at.y + GRID_ROW }, { x: at.x, y: at.y - GRID_ROW }], points, byKey))
  }
  for (const [key, anchor] of above) {
    const at = points.get(anchor)
    if (!at) continue
    const aside = cellOf([byKey.get(key)!])
    points.set(key, freePoint(byKey.get(key)!, [{ x: at.x, y: at.y - LEVEL }, { x: at.x - aside, y: at.y - LEVEL }, { x: at.x + aside, y: at.y - LEVEL }, { x: at.x - aside, y: at.y }, { x: at.x + aside, y: at.y }], points, byKey))
  }

  // Devices without cables close the picture: gateways, then switches, then machines, each in rows of their own.
  if (lonely.length) {
    const cell = cellOf(lonely.map((key) => byKey.get(key)!))
    const all = [...points.values()]
    const middle = all.length ? (Math.min(...all.map((point) => point.x)) + Math.max(...all.map((point) => point.x))) / 2 : 0
    let y = all.length ? Math.max(...all.map((point) => point.y)) + LEVEL : 0
    for (const kind of ["gateway", "forwarding", "device"] as const) {
      const row = lonely.filter((key) => byKey.get(key)!.kind === kind)
      for (let from = 0; from < row.length; from += 5) {
        const line = row.slice(from, from + 5)
        line.forEach((key, index) => points.set(key, { x: middle + (index - (line.length - 1) / 2) * cell, y }))
        y += GRID_ROW
      }
    }
  }

  if (!points.size) return { points, width: MIN_WIDTH, height: 0 }
  const minX = Math.min(...[...points].map(([key, p]) => p.x - halfWidth(byKey.get(key)!)))
  const maxX = Math.max(...[...points].map(([key, p]) => p.x + halfWidth(byKey.get(key)!)))
  const ys = [...points.values()].map((point) => point.y)
  const minY = Math.min(...ys)
  const width = Math.ceil(Math.max(MIN_WIDTH, maxX - minX + 2 * MARGIN_X))
  const shiftX = (width - (maxX - minX)) / 2 - minX
  for (const [key, point] of points) points.set(key, { x: Math.round(point.x + shiftX), y: Math.round(point.y - minY + MARGIN_TOP) })
  return { points, width, height: Math.ceil(Math.max(...ys) - minY + MARGIN_TOP + MARGIN_BOTTOM) }
}

/**
 * Places the devices that have no stored position next to what they are connected to, never on top
 * of another one. The stored ones are returned as they are.
 */
export function placeBeside(nodes: LayoutNode[], edges: LayoutEdge[], stored: Map<string, LayoutPoint>, width: number): Map<string, LayoutPoint> {
  const { byKey, net, con } = graphOf(nodes, edges)
  const points = new Map(stored)
  const inside = (point: LayoutPoint) => point.x >= MARGIN_X && point.x <= width - MARGIN_X && point.y >= MARGIN_TOP
  const neighbours = (key: string) => [...net.get(key)!, ...con.get(key)!].filter((other) => points.has(other))
  const waiting = nodes.filter((node) => !points.has(node.key))
  while (waiting.length) {
    // Those next to something already placed go first, so a new chain grows outwards from the old picture.
    const index = Math.max(0, waiting.findIndex((node) => neighbours(node.key).length))
    const [node] = waiting.splice(index, 1)
    const around = neighbours(node.key).map((key) => points.get(key)!)
    let preferred: LayoutPoint[]
    if (around.length) {
      const x = around.reduce((sum, point) => sum + point.x, 0) / around.length
      const y = around.reduce((sum, point) => sum + point.y, 0) / around.length
      const aside = cellOf([node])
      const level = node.kind === "gateway" ? -LEVEL : LEVEL
      preferred = around.length > 1 ? [{ x, y }, { x, y: y + LEVEL }, { x, y: y - LEVEL }]
        : [{ x, y: y + level }, { x: x + aside, y: y + level }, { x: x - aside, y: y + level }, { x: x + aside * 1.5, y }, { x: x - aside * 1.5, y }, { x, y: y - level }]
    } else {
      const all = [...points.values()]
      preferred = [all.length
        ? { x: Math.min(...all.map((point) => point.x)), y: Math.max(...all.map((point) => point.y)) + GRID_ROW }
        : { x: width / 2, y: MARGIN_TOP }]
    }
    const held = preferred.map((point) => ({ x: Math.max(MARGIN_X, Math.min(width - MARGIN_X, point.x)), y: Math.max(MARGIN_TOP, point.y) }))
    points.set(node.key, freePoint(node, held, points, byKey, inside))
  }
  return points
}
