import { ExternalLink, Link, MapPin, Waypoints } from "lucide-react"

const ICONS = { "gateway.subnet": Waypoints, ip: MapPin, "external.link": ExternalLink, "ip.link": Link } as const
export type PlaceholderIconKind = keyof typeof ICONS

/** The kind of a substitution, the same sign in the menu and in the chip inside the text. */
export function PlaceholderIcon({ kind, className = "h-4 w-4 shrink-0 text-muted-foreground" }: { kind: PlaceholderIconKind; className?: string }) {
  const Icon = ICONS[kind]
  return <Icon aria-hidden="true" data-placeholder-icon={kind} className={className} />
}
