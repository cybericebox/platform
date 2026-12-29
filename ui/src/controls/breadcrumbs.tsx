"use client"

import { useT } from "@host/i18n/useT"
import Link from "next/link"
import { cn } from "@host/utils/cn"

export type Crumb = { label: string; href?: string }

// The one way back on detail pages: "Section / Object". Every item but the last is a link, the last is the current page.
// Where the path does not fit (a phone) every name is cut with an ellipsis inside its own place, never over the next.
export function Breadcrumbs({ items, className }: { items: readonly Crumb[]; className?: string }) {
  const t = useT()
  if (items.length === 0) return null
  return (
    <nav aria-label={t("ui.breadcrumbs")} className={className}>
      <ol className={cn("ib-topbar__crumbs overflow-hidden")}>
        {items.map((item, index) => {
          const last = index === items.length - 1
          return (
            <li key={`${index}-${item.label}`}>
              {item.href && !last
                ? <Link href={item.href} className="truncate rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ib-action)]">{item.label}</Link>
                : <span aria-current={last ? "page" : undefined} className={cn("truncate", last && "text-[var(--ib-ink)]")}>{item.label}</span>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
