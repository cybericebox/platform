import { describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("../context", () => ({ useEditor: () => ({ goTo: vi.fn() }) }))

import { RESOURCES_CONFIG } from "@/test/resourcesConfig"
import { ResourcesConfigProvider } from "../../ResourcesConfigContext"
import { NodePanel } from "./NodePanel"
import { device, draftWith, FormHarness } from "./test/harness"

const GIB = 1024 ** 3
const size = (ID: string, cpu: number) => ({ ID, Blocks: cpu * 8, CPUMillicores: cpu * 1000, MemoryBytes: cpu * 2 * GIB })
// The frame of a machine is its own: 4 CPU / 8 GiB is inside it, 8 / 16 asks for approval. The containers' frame is far smaller.
const config = { ...RESOURCES_CONFIG, FrameBlocks: 8, VM: { Presets: [size("vm-large", 4), size("vm-max", 8)], DefaultPreset: "vm-large", Frame: RESOURCES_CONFIG.Frame, Ceiling: RESOURCES_CONFIG.Ceiling, FrameBlocks: 32, CeilingBlocks: 64 } }

const panel = (preset: string) => render(<ResourcesConfigProvider value={config}>
  <FormHarness draft={draftWith([device({ Profile: "vm", ResourcePreset: preset })])}>
    <NodePanel variantIndex={0} nodeKey="d1" readOnly={false} readOnlyReason="" onClose={() => {}} onConfigure={() => {}} onDelete={() => {}} />
  </FormHarness>
</ResourcesConfigProvider>)

describe("NodePanel: the size of a virtual machine", () => {
  it("asks for approval only above the machines' own frame", () => {
    expect(config.FrameBlocks).toBeLessThan(32)
    panel("vm-large")
    expect(screen.queryByText("exercises.res.tag.approval")).toBeNull()
    cleanup()
    panel("vm-max")
    expect(screen.getByText("exercises.res.tag.approval")).toBeInTheDocument()
  })
})
