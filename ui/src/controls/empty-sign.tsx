import type { CSSProperties, ComponentType, SVGProps } from "react"
import {
  Ban, Bell, Braces, CalendarDays, CalendarSearch, ClipboardList, Columns3, File, FileSearch, Image, KeyRound, LayoutTemplate, Link2, ListFilter,
  Puzzle, Search, Server, Tag, UserRound, UserSearch, Users, UsersRound, createLucideIcon,
} from "lucide-react"
import { cn } from "@host/utils/cn"

// What a small place is empty of. The sign is the one the sites already use for the thing; with the small magnifier
// when a search found nothing. A page names the kind, never an icon.

// A tag with the magnifier, drawn as lucide draws its «…-search» icons (there is none for a tag).
const TagSearch = createLucideIcon("tag-search", [
  ["path", { d: "M10 19.5 2.59 12.09A2 2 0 0 1 2 10.67V4a2 2 0 0 1 2-2h6.67a2 2 0 0 1 1.42.59L20 10.5", key: "tag" }],
  ["circle", { cx: "7", cy: "7", r: ".5", fill: "currentColor", key: "eye" }],
  ["circle", { cx: "17", cy: "17", r: "3", key: "glass" }],
  ["path", { d: "m21 21-1.9-1.9", key: "handle" }],
])

type Icon = ComponentType<SVGProps<SVGSVGElement>>
// [nothing yet, a search's own drawing where lucide (or the one above) has it]
const SIGNS = {
  any: [Search],
  person: [UserRound, UserSearch],
  group: [UsersRound],
  team: [Users],
  event: [CalendarDays, CalendarSearch],
  task: [Puzzle],
  tag: [Tag, TagSearch],
  stand: [Server],
  notification: [Bell],
  file: [File, FileSearch],
  link: [Link2],
  key: [KeyRound],
  forbidden: [Ban],
  variable: [Braces],
  image: [Image],
  form: [ClipboardList],
  page: [LayoutTemplate],
  column: [Columns3],
  filter: [ListFilter],
} satisfies Record<string, [Icon, Icon?]>

export type SignKind = keyof typeof SIGNS

// The corner of a sign without a «search» drawing is cut away for the small magnifier, whatever lies behind.
const CUT: CSSProperties = { maskImage: "radial-gradient(circle at 26px 26px, transparent 8px, #000 8.5px)" }

/** The sign and the words of a small empty place: a drop-down list, a popover, a menu, a side block. */
export function EmptySign({ kind, search = false, title, hint, className }: { kind: SignKind; /** A search found nothing (else there is nothing yet). */ search?: boolean; title: string; hint?: string; className?: string }) {
  const [Plain, Searched] = SIGNS[kind] as [Icon, Icon?]
  const Sign = search && Searched ? Searched : Plain
  const badge = search && !Searched && kind !== "any"
  return <div role={search ? "status" : undefined} data-empty-sign={kind} data-search={search || undefined} className={cn("flex flex-col items-center gap-1 px-4 py-2 text-center", className)}>
    <span className="relative inline-flex h-8 w-8">
      <Sign aria-hidden="true" strokeWidth={1.25} className="h-8 w-8 text-(--ib-dim)" style={badge ? CUT : undefined} />
      {badge && <Search aria-hidden="true" strokeWidth={1.75} className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 text-(--ib-dim)" />}
    </span>
    <p className="m-0 text-sm font-medium text-(--ib-ink)">{title}</p>
    {hint && <p className="m-0 text-xs text-(--ib-dim)">{hint}</p>}
  </div>
}
