"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import type { Crumb } from "@ui/controls/breadcrumbs"
import { FieldHelp } from "@host/components/ui/field-help"
import { cn } from "@host/utils/cn"
import { usePageMeta } from "@host/components/shell/PageTitle"

// The one page header (DS page-header.css): the page's only h1 with its help, one sub line, the page's buttons level with it, then the table's toolbar.
// A string title also becomes the document title; crumbs are shown in the top bar, not here.
export function PageHeader({ title, help, badge, sub, actions, crumbs, filters, onTitleLine = false }: {
  title: ReactNode
  /** What the page is for, behind "?" next to the title. */
  help?: string
  /** The state of the object, right after its name. */
  badge?: ReactNode
  sub?: ReactNode
  actions?: ReactNode
  crumbs?: readonly Crumb[]
  filters?: ReactNode
  /** The actions stand level with the title, not with the sub line. */
  onTitleLine?: boolean | "always"
}) {
  usePageMeta(typeof title === "string" ? title : null, crumbs)
  // The way back of a detail page; on a phone the bar shows the same path.
  const back = crumbs && crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined
  return (
    <header className="ib-page-header">
      {back?.href && <Link href={back.href} className="ib-page-header__back"><ArrowLeft aria-hidden="true" />{back.label}</Link>}
      <div className={cn("ib-page-header__top", onTitleLine && "!items-start", onTitleLine === "always" && "!flex-row [&_.ib-page-header\\_\\_actions>*]:!flex-none")}>
        <div className="ib-page-header__heading">
          <div className="flex min-w-0 items-center gap-2"><h1 className="ib-page-header__title">{title}</h1>{help && <span className="ib-page-header__help"><FieldHelp text={help} /></span>}{badge}</div>
          {sub && <p className="ib-page-header__sub">{sub}</p>}
        </div>
        {actions && <div className="ib-page-header__actions">{actions}</div>}
      </div>
      {filters && <div className="ib-page-header__filters">{filters}</div>}
    </header>
  )
}
