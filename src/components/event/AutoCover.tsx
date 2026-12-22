import type { CSSProperties } from "react"

import { autoCoverPattern, coverName } from "@/utils/autoCover"

/**
 * The drawn cover of a module, filling the width of its box at 120:68. A small one is the pattern alone, as the name
 * stands next to it; from 200px wide the name is written on it. Decorative for assistive technology.
 */
export function AutoCover({ name, className }: { name: string; className?: string }) {
  const { hue, cells } = autoCoverPattern(name)
  const title = coverName(name)
  return <span className={className ? `ib-autocover ${className}` : "ib-autocover"} style={{ "--cover-hue": hue } as CSSProperties} aria-hidden="true">
    <span className="ib-autocover__cubes">{cells.map((on, i) => <i key={i} data-on={on || undefined} />)}</span>
    {title && <span className="ib-autocover__title">{title}</span>}
  </span>
}
