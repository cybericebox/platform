"use client"

import { useT } from "@/i18n/useT"
import { useEventSiteAddress } from "@/lib/eventSite"
import { ExternalLink } from "lucide-react"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

/** `line`: a table cell, where the domain is the same in every row: only the event's own part is shown; the link and the tooltip keep the whole address. */
export function EventSiteLink({ tag, path = "", tooltip, line = false }: { tag: string; path?: string; tooltip?: string; line?: boolean }) {
  const t = useT()
  const { domain, base, address } = useEventSiteAddress(tag, path)
  const hint = tooltip ?? t("admin.events.action.openSite")
  if (!address) return <span className="font-mono text-xs text-muted-foreground">{tag}</span>
  return <HoverTooltip text={line ? `${hint}: ${tag}.${domain}` : hint} className={line ? "min-w-0 max-w-full" : undefined}>
    <a href={address} target="_blank" rel="noopener noreferrer"
      aria-label={`${hint}: ${base}`}
      className="inline-flex max-w-full items-center gap-1.5 rounded-md text-muted-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      <span className={line ? "min-w-0 truncate font-mono text-xs" : "break-all font-mono text-xs"}>{line ? tag : `${tag}.${domain}`}</span>
      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
    </a>
  </HoverTooltip>
}
