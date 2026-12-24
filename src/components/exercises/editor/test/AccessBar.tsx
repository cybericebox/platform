"use client"

import { useT } from "@/i18n/useT"
import { BookOpen, Columns2, Globe, Grid2x2, LayoutPanelTop, Monitor, Rows2, Terminal, type LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/utils/cn"
import { MAX_WINDOWS, type LabAccess, type WindowKind, type WindowLayout } from "./windows"

export const KIND_ICON: Record<WindowKind, LucideIcon> = { terminal: Terminal, vnc: Monitor, http: Globe }
const LAYOUT_ICON: Record<WindowLayout, LucideIcon> = { cols: Columns2, rows: Rows2, main: LayoutPanelTop, grid: Grid2x2 }

/**
 * The one place that gathers every way into the lab: each button opens a window beside the task and closes it again. The first
 * button is the task itself, so the windows may take all the room. On a narrow screen the same buttons switch between them.
 */
export function AccessBar({ items, open, taskShown, narrow, layouts, layout, onLayout, onToggle, onTask }: {
  items: LabAccess[]
  /** The ids of the open windows; on a narrow screen the one that is in view. */
  open: ReadonlySet<string>
  taskShown: boolean
  narrow: boolean
  layouts: WindowLayout[]
  layout: WindowLayout
  onLayout: (layout: WindowLayout) => void
  onToggle: (item: LabAccess) => void
  onTask: () => void
}) {
  const t = useT()
  const full = !narrow && open.size >= MAX_WINDOWS
  const several = (item: LabAccess) => item.kind === "http" && items.filter((other) => other.kind === "http" && other.device === item.device).length > 1
  const button = "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:h-11"
  const look = (on: boolean) => on ? "border-[var(--ib-action)] bg-card font-medium text-foreground" : "border-border bg-card text-muted-foreground enabled:hover:text-foreground enabled:hover:bg-[var(--ib-hover)]"
  const Layout = LAYOUT_ICON[layout]
  return <div role="toolbar" aria-label={t("ed.d.win.bar")} className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 py-2">
    <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none]">
      <button type="button" aria-pressed={taskShown} disabled={!narrow && open.size === 0} onClick={onTask} className={cn(button, look(taskShown), "disabled:cursor-default disabled:opacity-100")}>
        <BookOpen aria-hidden="true" size={16} />{t("ed.d.win.task")}
      </button>
      <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />
      {items.map((item) => {
        const Icon = KIND_ICON[item.kind]
        const on = open.has(item.id)
        const blocked = !item.ready || (full && !on)
        return <HoverTooltip key={item.id} text={!item.ready ? t("ed.d.win.later") : full && !on ? t("ed.d.win.limit", { max: MAX_WINDOWS }) : t(`ed.d.win.kind.${item.kind}`)}>
          <span className="shrink-0"><button type="button" aria-pressed={on} disabled={blocked} aria-label={t("ed.d.win.open", { kind: t(`ed.d.win.kind.${item.kind}`), device: item.device })} onClick={() => onToggle(item)} className={cn(button, look(on))}>
            {item.ready ? <Icon aria-hidden="true" size={16} /> : <Spinner size="sm" label={t("ed.d.win.later")} />}
            <span className="font-mono">{item.device}{several(item) ? `:${item.port}` : ""}</span>
          </button></span>
        </HoverTooltip>
      })}
    </div>
    {!narrow && layouts.length > 1 && <DropdownMenu>
      <HoverTooltip text={t("ed.d.win.layout")}>
        <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label={t("ed.d.win.layout")}><Layout aria-hidden="true" size={16} /></Button></DropdownMenuTrigger>
      </HoverTooltip>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuRadioGroup value={layout} onValueChange={(value) => onLayout(value as WindowLayout)}>
          {layouts.map((value) => { const Icon = LAYOUT_ICON[value]; return <DropdownMenuRadioItem key={value} value={value}><span className="flex items-center gap-2"><Icon aria-hidden="true" size={16} className="text-muted-foreground" />{t(`ed.d.win.layout.${value}`)}</span></DropdownMenuRadioItem> })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>}
  </div>
}
