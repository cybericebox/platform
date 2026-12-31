"use client"

import { useCallback } from "react"
import { useAccess } from "@/lib/access"
import { useRole } from "@/lib/useRole"
import { ENTRIES, ITEMS, type Child } from "./menu"

/** The menu rows as far as rights go: a page is open to who sees its item. */
const PAGES: Child[] = [...(ITEMS as Child[]), ...ENTRIES.flatMap((entry) => ("single" in entry ? [entry.single] : entry.children))]

/** The menu row a link leads under: the most exact one; none for an address outside the menu. */
function pageOf(href: string): Child | undefined {
  const path = href.split(/[?#]/)[0].replace(/\/$/, "") || "/"
  const holds = (root: string) => path === root || path.startsWith(root + "/")
  return PAGES.filter((page) => holds(page.href) || (!!page.also && holds(page.also))).sort((a, b) => b.href.length - a.href.length)[0]
}

/** Whether a link may be drawn for this person: the same rule as the menu. */
export function useMayOpen() {
  const { can } = useRole()
  const { has } = useAccess()
  return useCallback((href: string) => {
    const page = pageOf(href)
    if (!page) return true
    const allowed = !page.perm || (Array.isArray(page.perm) ? page.perm.some(can) : can(page.perm))
    return page.either ? has(page.right!) || allowed : page.right ? has(page.right) : allowed
  }, [can, has])
}
