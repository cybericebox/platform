/**
 * The automatic places of the diagram: what is drawn stays where it is when one device is placed by hand.
 */
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'

vi.mock('@/i18n/t', () => ({ t: (key: string) => key }))

import { TopologyDiagram } from './TopologyDiagram'
import { emptyDevice, type TopologyFormValues } from '@/lib/exerciseSchemas'

const device = (ID: string, Type: 'node' | 'unmanaged-switch' = 'node') => ({ ...emptyDevice(), ID, Name: ID, Type })
const cable = (a: string, b: string, port = 1) => ({ Endpoints: [
  { Kind: 'device' as const, DeviceID: a, Interface: 'eth0' },
  { Kind: 'device' as const, DeviceID: b, Interface: `GigabitEthernet0/${port}` },
] })
const topology: TopologyFormValues = {
  Variables: [],
  Devices: [device('a'), device('b'), device('sw', 'unmanaged-switch'), device('r'), device('sw2', 'unmanaged-switch'), device('c')],
  Connections: [cable('a', 'sw', 1), cable('b', 'sw', 2), cable('r', 'sw', 3), cable('r', 'sw2', 1), cable('c', 'sw2', 2)],
  VisualRender: null,
}

const centers = (container: HTMLElement) => Object.fromEntries(topology.Devices.map(({ ID }) => {
  const icon = container.querySelector(`[data-testid="node-${ID}"] [data-icon-hitbox]`)!
  return [ID, [Math.round(Number(icon.getAttribute('x')) + 28), Math.round(Number(icon.getAttribute('y')) + 28)]]
}))

type Box = { name: string; x: number; y: number; w: number; h: number }
const overlapping = (boxes: Box[]) => boxes.flatMap((a, index) => boxes.slice(index + 1)
  .filter((b) => Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h).map((b) => `${a.name} / ${b.name}`))
/** Icons, names and port labels as drawn, with half sizes a little under the glyphs of a 12px font. */
const drawn = (container: HTMLElement): Box[] => {
  const at = (element: Element, key: string) => Number(element.getAttribute(key))
  return [
    ...[...container.querySelectorAll('[data-icon-hitbox]')].map((icon, index) => ({ name: `icon ${index}`, x: at(icon, 'x') + 28, y: at(icon, 'y') + 28, w: 19, h: 19 })),
    ...[...container.querySelectorAll('[data-node-label], [data-port-label]')].map((text) => ({ name: text.textContent!, x: at(text, 'x'), y: at(text, 'y') - 4, w: text.textContent!.length * 3, h: 6 })),
  ]
}

describe('TopologyDiagram automatic places', () => {
  it.each([
    ['one network', topology.Devices, topology.Connections],
    ['two networks with a router', topology.Devices, topology.Connections],
    ['a chain', [device('a'), device('b'), device('c')], [cable('a', 'b'), { Endpoints: [{ Kind: 'device' as const, DeviceID: 'b', Interface: 'eth1' }, { Kind: 'device' as const, DeviceID: 'c', Interface: 'eth0' }] }]],
  ])('draws %s with no icon, name or port label on another', (_, devices, connections) => {
    const { container } = render(<TopologyDiagram topology={{ Variables: [], Devices: devices, Connections: connections, VisualRender: null }} />)
    expect(overlapping(drawn(container))).toEqual([])
  })

  it('keeps the places of the others, pixel for pixel, when one device is moved', () => {
    const onPositionChange = vi.fn()
    const onPositionsPin = vi.fn()
    const { container, rerender } = render(<TopologyDiagram topology={topology} onPositionChange={onPositionChange} onPositionsPin={onPositionsPin} />)
    const before = centers(container)
    fireEvent.keyDown(container.querySelector('[data-testid="node-a"]')!, { key: 'ArrowRight' })

    expect(onPositionsPin).toHaveBeenCalledTimes(1)
    const [pinned, canvas] = onPositionsPin.mock.calls[0]
    expect(Object.keys(pinned).sort()).toEqual(['b', 'c', 'r', 'sw', 'sw2'])
    const [key, position] = onPositionChange.mock.calls[0]
    rerender(<TopologyDiagram topology={{ ...topology, VisualRender: { version: 1, canvas, positions: { ...pinned, [key]: position } } }} />)

    const after = centers(container)
    expect(after.a[0]).toBeGreaterThan(before.a[0])
    for (const id of ['b', 'c', 'r', 'sw', 'sw2']) {
      expect(Math.abs(after[id][0] - before[id][0])).toBeLessThanOrEqual(1)
      expect(Math.abs(after[id][1] - before[id][1])).toBeLessThanOrEqual(1)
    }
  })
})
