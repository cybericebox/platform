"use client"

import { cn } from "@/utils/cn"
import { ConsolePanel } from "./ConsolePanel"
import type { LabAccess, WindowKind, WindowLayout } from "./windows"

/** The shares of the space; the windows keep their order, so none of them is loaded again when the layout changes. */
function gridOf(layout: WindowLayout, count: number): React.CSSProperties {
  if (layout === "rows") return { gridTemplateRows: `repeat(${count}, minmax(0, 1fr))` }
  if (layout === "main") return { gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gridTemplateRows: "repeat(2, minmax(0, 1fr))" }
  if (layout === "grid") return { gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gridTemplateRows: "repeat(2, minmax(0, 1fr))" }
  return { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }
}

/**
 * The open windows of the lab, sharing the space evenly. One of them may cover the whole laboratory (`full`) and go back. A window
 * that is out of view stays loaded: its session goes on.
 */
export function WindowGrid({ deployId, windows, layout, full, only, onFull, onClose, support, tools }: {
  deployId: string
  windows: LabAccess[]
  layout: WindowLayout
  /** The window that covers everything. */
  full: string | null
  /** A narrow screen shows one window at a time: its id. */
  only?: string | null
  onFull: (id: string | null) => void
  onClose: (id: string) => void
  /** Extra controls for the head of the windows. */
  tools?: React.ReactNode
  /** Whether the laboratories can open this kind at all, and why not. */
  support: (kind: WindowKind) => { allowed: boolean; reason: string }
}) {
  const single = only !== undefined
  return <div data-testid="lab-windows" data-layout={layout} className="grid h-full min-h-0 min-w-0 gap-2 p-2" style={single ? undefined : gridOf(layout, windows.length)}>
    {windows.map((item, index) => <ConsolePanel key={item.id} deployId={deployId} device={item.device} port={item.port} access={item.kind} {...support(item.kind)} tools={tools}
      full={full === item.id} onFull={single ? undefined : () => onFull(full === item.id ? null : item.id)} onClose={() => onClose(item.id)}
      className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden bg-card", full === item.id ? "absolute inset-0 z-20" : "rounded-lg border border-border",
        single && only !== item.id && "hidden", !single && layout === "main" && index === 0 && "col-span-2")} />)}
  </div>
}
