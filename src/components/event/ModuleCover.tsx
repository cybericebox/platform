import { coverName, drawModuleCover, type CoverSize, type ModuleCoverData } from "@/utils/moduleCover"

const SIZES: readonly CoverSize[] = ["small", "medium", "large"]

/**
 * The drawn cover of a module, filling the width of its box at 120:68: the main object alone when it is narrow, the
 * scene with the name from 200px. Decorative for assistive technology: the name stands next to it.
 */
export function ModuleCover({ cover, title = "", className }: { cover: ModuleCoverData | null | undefined; title?: string; className?: string }) {
  const { ground, accent, views } = drawModuleCover(cover, title)
  const name = coverName(title)
  return <span className={className ? `ib-cover ${className}` : "ib-cover"} data-ground={ground} data-accent={accent} aria-hidden="true">
    {SIZES.map((size) =>
      // The markup is ours: fixed drawings and numbers, never text of a user or of the server.
      // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml
      <svg key={size} className="ib-cover__art" data-size={size} viewBox={views[size].viewBox} preserveAspectRatio="xMidYMid meet" focusable="false" dangerouslySetInnerHTML={{ __html: views[size].markup }} />)}
    {name && <span className="ib-cover__title">{name}</span>}
  </span>
}
