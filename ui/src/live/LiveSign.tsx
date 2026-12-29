"use client"

import { Radio, Unplug } from "lucide-react"
import { HoverTooltip } from "@ui/controls/hover-tooltip"
import { useT } from "@host/i18n/useT"

// The one sign of a page that updates itself, in the head before «⋯»: a small mark and the time of the last update.
// Green while the updates come, grey when the connection is lost. A page that does not update itself has none.
const two = (value: number) => String(value).padStart(2, "0")

export function LiveSign({ updatedAt, offline = false, note }: {
  /** The last moment the data was confirmed fresh; 0: nothing read yet. */
  updatedAt: number
  offline?: boolean
  /** One more sentence of the page in the tooltip. */
  note?: string
}) {
  const t = useT()
  if (updatedAt <= 0 && !offline) return null
  const at = new Date(updatedAt)
  const short = updatedAt > 0 ? `${two(at.getHours())}:${two(at.getMinutes())}` : "—"
  const full = updatedAt > 0 ? `${short}:${two(at.getSeconds())}` : "—"
  const words = t(offline ? "ui.live.off" : "ui.live.on", { time: full })
  const text = note ? `${words}. ${note}` : words
  const Icon = offline ? Unplug : Radio
  return <HoverTooltip text={text} side="bottom">
    <span className={`ib-live${offline ? " is-off" : ""}`} role="status" aria-live="off" tabIndex={0} aria-label={text}>
      <Icon size={14} aria-hidden="true" /><span aria-hidden="true">{short}</span>
    </span>
  </HoverTooltip>
}
