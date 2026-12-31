"use client"

// The quiet outline in the bottom right corner of a page with one message or one action and much empty room. A fixed
// set of kinds, chosen by the meaning of the page; a page never passes a drawing of its own.
import "./page-outline.css"

export type OutlineKind = "servers" | "laptop" | "shield" | "network" | "keys"

export function PageOutline({ kind, form = false }: {
  kind: OutlineKind
  /** A form stands under the words: the outline needs a wide and tall screen to keep clear of it. */
  form?: boolean
}) {
  return <div aria-hidden="true" data-page-outline={kind} className={["page-outline", `page-outline--${kind}`, form && "page-outline--form"].filter(Boolean).join(" ")} />
}
