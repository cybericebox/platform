import type { SVGProps } from "react"
import type { TopologyIconKey } from "@/lib/topologyIcons"
import { DEVICE_ART } from "./deviceIconArt"

export type TopologyGlyphKind = TopologyIconKey

export function TopologyGlyph({ kind, ...props }: SVGProps<SVGSVGElement> & { kind: TopologyGlyphKind }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-topology-glyph={kind} {...props}>
    {DEVICE_ART[kind]}
  </svg>
}
