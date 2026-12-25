import { describe, expect, it } from "vitest"
import { autoLayout, nodesOverlap, placeBeside, type LayoutEdge, type LayoutNode, type LayoutPoint } from "./topologyLayout"

const sw = (key: string): LayoutNode => ({ key, label: key, kind: "forwarding" })
const pc = (key: string): LayoutNode => ({ key, label: key, kind: "device" })
const gw = (key: string): LayoutNode => ({ key, label: key, kind: "gateway" })
const net = (a: string, b: string): LayoutEdge => ({ a, b, console: false })
const cable = (a: string, b: string): LayoutEdge => ({ a, b, console: true })

function overlaps(nodes: LayoutNode[], points: Map<string, LayoutPoint>): string[] {
  return nodes.flatMap((a, index) => nodes.slice(index + 1).filter((b) => nodesOverlap(a, points.get(a.key)!, b, points.get(b.key)!)).map((b) => `${a.key} / ${b.key}`))
}

function checked(nodes: LayoutNode[], edges: LayoutEdge[]) {
  const layout = autoLayout(nodes, edges)
  expect(layout.points.size).toBe(nodes.length)
  expect(overlaps(nodes, layout.points)).toEqual([])
  for (const point of layout.points.values()) {
    expect(point.x).toBeGreaterThanOrEqual(70)
    expect(point.x).toBeLessThanOrEqual(layout.width - 70)
    expect(point.y).toBeGreaterThanOrEqual(48)
    expect(point.y).toBeLessThan(layout.height)
  }
  expect(autoLayout(nodes, edges)).toEqual(layout)
  return (key: string) => layout.points.get(key)!
}

const offices = {
  nodes: [pc("a1"), pc("a2"), pc("a3"), sw("sw-a"), pc("router"), sw("sw-b"), pc("b1"), pc("b2"), gw("vpn")],
  edges: [net("a1", "sw-a"), net("a2", "sw-a"), net("a3", "sw-a"), net("router", "sw-a"), net("router", "sw-b"), net("b1", "sw-b"), net("b2", "sw-b"), net("vpn", "sw-a")],
}

describe("autoLayout", () => {
  it("puts one machine in the middle of the narrowest canvas", () => {
    const at = checked([pc("web")], [])
    expect(at("web").x).toBe(340)
  })

  it("draws a network as a switch with its machines in a row below and its gateway above", () => {
    const at = checked([pc("a"), pc("b"), pc("c"), sw("sw"), gw("vpn")], [net("a", "sw"), net("b", "sw"), net("c", "sw"), net("vpn", "sw")])
    expect(new Set([at("a").y, at("b").y, at("c").y]).size).toBe(1)
    expect(at("a").y).toBeGreaterThan(at("sw").y)
    expect(at("vpn").y).toBeLessThan(at("sw").y)
    expect(at("vpn").x).toBe(at("sw").x)
  })

  it("stands two offices side by side with the router between them", () => {
    const at = checked(offices.nodes, offices.edges)
    expect(at("sw-a").y).toBe(at("sw-b").y)
    expect(at("router").x).toBeGreaterThan(at("sw-a").x)
    expect(at("router").x).toBeLessThan(at("sw-b").x)
    const right = Math.max(at("a1").x, at("a2").x, at("a3").x)
    expect(right).toBeLessThan(Math.min(at("b1").x, at("b2").x))
  })

  it("stands a machine of two networks between them", () => {
    const at = checked([sw("s1"), sw("s2"), pc("a"), pc("b"), pc("both")], [net("a", "s1"), net("b", "s2"), net("both", "s1"), net("both", "s2")])
    expect(at("both").x).toBeGreaterThan(at("s1").x)
    expect(at("both").x).toBeLessThan(at("s2").x)
  })

  it("stands a second device of the same two networks between them as well", () => {
    const at = checked([sw("s1"), sw("s2"), pc("r1"), pc("r2"), pc("a"), pc("b")],
      [net("r1", "s1"), net("r1", "s2"), net("r2", "s1"), net("r2", "s2"), net("a", "s1"), net("b", "s2")])
    for (const key of ["r1", "r2"]) {
      expect(at(key).x).toBeGreaterThan(Math.min(at("s1").x, at("s2").x))
      expect(at(key).x).toBeLessThan(Math.max(at("s1").x, at("s2").x))
    }
  })

  it("stands devices of a console cable beside each other", () => {
    const at = checked([sw("sw"), pc("a"), pc("b"), pc("c"), pc("laptop")], [net("a", "sw"), net("b", "sw"), net("c", "sw"), cable("a", "c"), cable("laptop", "sw")])
    const row = ["a", "b", "c"].sort((left, right) => at(left).x - at(right).x)
    expect(Math.abs(row.indexOf("a") - row.indexOf("c"))).toBe(1)
    expect(at("laptop").y).toBe(at("sw").y)
  })

  it("turns two linked routers towards each other, so their cable runs through nobody", () => {
    const at = checked([sw("s1"), sw("s2"), pc("jump"), pc("r1"), pc("a"), pc("r2"), pc("b")],
      [net("jump", "s1"), net("jump", "s2"), net("r1", "s1"), net("a", "s1"), net("r2", "s2"), net("b", "s2"), net("r1", "r2")])
    expect(at("r1").x).toBeGreaterThan(at("a").x)
    expect(at("r2").x).toBeLessThan(at("b").x)
  })

  it("closes the picture with the devices without cables", () => {
    const at = checked([pc("free"), sw("sw"), pc("a"), pc("b")], [net("a", "sw"), net("b", "sw")])
    expect(at("free").y).toBeGreaterThan(at("a").y)
  })

  it.each([1, 2, 5, 12, 40])("never overlaps %i devices of one network", (count) => {
    const nodes = [sw("sw"), ...Array.from({ length: count }, (_, i) => pc(`machine-number-${i}`))]
    checked(nodes, nodes.slice(1).map((node) => net(node.key, "sw")))
  })

  it("never overlaps forty devices of several networks, a chain, rings and loose ones", () => {
    const switches = [0, 1, 2, 3].map((i) => sw(`switch-${i}`))
    const machines = Array.from({ length: 28 }, (_, i) => pc(`workstation-in-the-office-${i}`))
    const routers = [pc("r1"), pc("r2"), pc("r3"), pc("r4")]
    const loose = [pc("x"), pc("y"), sw("z"), gw("internet")]
    checked([...switches, ...machines, ...routers, ...loose], [
      ...machines.map((node, i) => net(node.key, switches[i % 4].key)),
      ...routers.flatMap((node, i) => [net(node.key, switches[i].key), net(node.key, switches[(i + 1) % 4].key)]),
      cable(machines[0].key, machines[9].key),
    ])
  })

  it("never overlaps a long chain of routers", () => {
    const nodes = Array.from({ length: 12 }, (_, i) => pc(`r${i}`))
    checked(nodes, nodes.slice(1).map((node, i) => net(node.key, nodes[i].key)))
  })
})

describe("placeBeside", () => {
  const stored = new Map([["sw", { x: 300, y: 200 }], ["a", { x: 300, y: 340 }], ["vpn", { x: 300, y: 60 }]])
  const nodes = [sw("sw"), pc("a"), gw("vpn")]
  const edges = [net("a", "sw"), net("vpn", "sw")]

  it("never moves a stored device and sets a new one near what it is connected to, not on top", () => {
    const all = [...nodes, pc("new")]
    const points = placeBeside(all, [...edges, net("new", "sw")], stored, 960)
    for (const [key, point] of stored) expect(points.get(key)).toEqual(point)
    expect(overlaps(all, points)).toEqual([])
    expect(Math.hypot(points.get("new")!.x - 300, points.get("new")!.y - 200)).toBeLessThan(220)
  })

  it("places a new chain outwards from the old picture, and an unconnected device below it", () => {
    const all = [...nodes, pc("far"), sw("near"), pc("free")]
    const points = placeBeside(all, [...edges, net("near", "sw"), net("far", "near")], stored, 960)
    expect(overlaps(all, points)).toEqual([])
    expect(points.get("free")!.y).toBeGreaterThan(Math.max(...[...stored.values()].map((point) => point.y)))
    expect(points.size).toBe(all.length)
  })

  it("finds room for many new devices on one switch inside the canvas width", () => {
    const added = Array.from({ length: 25 }, (_, i) => pc(`n${i}`))
    const all = [...nodes, ...added]
    const points = placeBeside(all, [...edges, ...added.map((node) => net(node.key, "sw"))], stored, 680)
    expect(overlaps(all, points)).toEqual([])
    for (const point of points.values()) expect(point.x >= 70 && point.x <= 610).toBe(true)
  })
})

describe("a network with a single machine", () => {
  it.each([[["vpn", "sw", "app"]], [["app", "sw", "vpn"]], [["app", "vpn", "sw"]]])("reads from the gateway down in the order %s", (order) => {
    const nodes = { vpn: gw("vpn"), sw: sw("sw"), app: pc("app") }
    const at = checked(order.map((key) => nodes[key as keyof typeof nodes]), [net("vpn", "sw"), net("sw", "app")])
    expect(at("vpn").y).toBeLessThan(at("sw").y)
    expect(at("sw").y).toBeLessThan(at("app").y)
    expect(new Set([at("vpn").x, at("sw").x, at("app").x]).size).toBe(1)
  })
})
