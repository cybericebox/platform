import type { ReactNode } from "react"

const TONES = { ok: "ib-tag--ok", danger: "ib-tag--danger", info: "ib-tag--warn", neutral: "" } as const

/** A status word as the panel tags it (ds-v2 `.ib-tag`). */
export function Badge({ tone = "neutral", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`ib-tag ${TONES[tone]}`.trim()}>{children}</span>
}
