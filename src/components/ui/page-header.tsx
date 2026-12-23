"use client"

import type { ReactNode } from "react"
import type { Crumb } from "@/components/ui/breadcrumbs"
import { cn } from "@/utils/cn"
import { usePageMeta } from "@/components/shell/PageTitle"

// The one page header (DS page-header.css): the page's only h1, count, one sub line, actions, then a filters row.
// A string title also becomes the document title; crumbs are shown in the top bar, not here.
export function PageHeader({ title, count, sub, actions, crumbs, filters, onTitleLine = false }: {
  title: ReactNode
  count?: number | string
  sub?: ReactNode
  actions?: ReactNode
  crumbs?: readonly Crumb[]
  filters?: ReactNode
  /** The actions stand level with the title, not with the sub line. */
  onTitleLine?: boolean | "always"
}) {
  usePageMeta(typeof title === "string" ? title : null, crumbs)
  return (
    <header className="ib-page-header">
      <div className={cn("ib-page-header__top", onTitleLine && "!items-start", onTitleLine === "always" && "!flex-row [&_.ib-page-header\\_\\_actions>*]:!flex-none")}>
        <div className="ib-page-header__heading">
          <h1 className="ib-page-header__title">{title}{count !== undefined && <span className="ib-page-header__count">{count}</span>}</h1>
          {sub && <p className="ib-page-header__sub">{sub}</p>}
        </div>
        {actions && <div className="ib-page-header__actions">{actions}</div>}
      </div>
      {filters && <div className="ib-page-header__filters">{filters}</div>}
    </header>
  )
}
