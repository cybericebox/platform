import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { TOPOLOGY_ICON_GROUPS, TOPOLOGY_ICONS, type TopologyIconKey } from '@/lib/topologyIcons'
import { TopologyGlyph } from './TopologyGlyph'

const keys = Object.keys(TOPOLOGY_ICONS) as TopologyIconKey[]

describe('TopologyGlyph', () => {
  it('draws every device kind, each differently', () => {
    const drawings = keys.map((kind) => render(<TopologyGlyph kind={kind} />).container.querySelector('svg')!.innerHTML)
    expect(drawings.every(Boolean)).toBe(true)
    expect(new Set(drawings).size).toBe(keys.length)
  })

  it('offers each kind in exactly one group', () => {
    expect(TOPOLOGY_ICON_GROUPS.flatMap((group) => group.keys).sort()).toEqual([...keys].sort())
    expect(keys).toHaveLength(27)
  })
})
