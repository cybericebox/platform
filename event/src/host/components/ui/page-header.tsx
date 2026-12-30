"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { ArrowLeft, CircleHelp } from "lucide-react"
import { EventTooltip } from "@/components/ui/EventTooltip"
import { useT } from "@/i18n/useT"
import { cn } from "@/utils/cn"

export type Crumb = { label: string; href?: string }

// The one page header of an index page: the page's only h1 with its help, one sub line, the page's buttons level with it.
export function PageHeader({ title, help, badge, sub, actions, crumbs, filters, onTitleLine = false }: {
  title: ReactNode
  /** What the page is for, behind "?" next to the title. */
  help?: string
  /** The state of the object, right after its name. */
  badge?: ReactNode
  sub?: ReactNode
  actions?: ReactNode
  /** The way here: the one before the last is the way back of a detail page. */
  crumbs?: readonly Crumb[]
  filters?: ReactNode
  /** The actions stand level with the title, not with the sub line. */
  onTitleLine?: boolean | "always"
}) {
  const t = useT()
  const back = crumbs && crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined
  return (
    <header className="ib-page-header">
      {back?.href && <Link href={back.href} className="ib-page-header__back"><ArrowLeft aria-hidden="true" />{back.label}</Link>}
      <div className={cn("ib-page-header__top", onTitleLine && "!items-start", onTitleLine === "always" && "!flex-row [&_.ib-page-header\\_\\_actions>*]:!flex-none")}>
        <div className="ib-page-header__heading">
          <div className="flex min-w-0 items-center gap-2"><h1 className="ib-page-header__title">{title}</h1>
            {help && <EventTooltip help content={help}>{(id) => <button className="event-brand-help" type="button" aria-label={t("ui.table.help")} aria-describedby={id}><CircleHelp size={15} /></button>}</EventTooltip>}
            {badge}</div>
          {sub && <p className="ib-page-header__sub">{sub}</p>}
        </div>
        {actions && <div className="ib-page-header__actions">{actions}</div>}
      </div>
      {filters && <div className="ib-page-header__filters">{filters}</div>}
    </header>
  )
}