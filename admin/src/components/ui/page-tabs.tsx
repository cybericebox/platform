"use client"

import { useCallback, useState, type ReactNode } from "react"
import { useSearchParams } from "next/navigation"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export type PageTab<V extends string> = { value: V; label: string; badge?: ReactNode; content: ReactNode }

/**
 * The open tab, kept in the address (the first one is left out). Another tab is another table: of the rest of the
 * address only `keep` (which object the page is about) stays, so a search or a page number does not follow.
 */
export function usePageTab<V extends string>(tabs: readonly V[], keep: readonly string[]): [V, (tab: V) => void] {
  const params = useSearchParams()
  const [tab, setTab] = useState<V>(() => tabs.find((value) => value === params?.get("tab")) ?? tabs[0])
  const set = useCallback((next: V) => {
    const from = new URLSearchParams(window.location.search)
    const to = new URLSearchParams()
    for (const key of keep) { const value = from.get(key); if (value) to.set(key, value) }
    if (next !== tabs[0]) to.set("tab", next)
    const query = to.toString()
    // Null, not the current state: with its own state Next takes the change for its own and later puts the old address back.
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`)
    setTab(next)
  }, [tabs, keep])
  return [tabs.includes(tab) ? tab : tabs[0], set]
}

/** The tabs of an object page: they stay with the title, only what is under them scrolls. */
export function PageTabs<V extends string>({ tabs, value, onChange, label }: { tabs: readonly PageTab<V>[]; value: V; onChange: (value: V) => void; label: string }) {
  return <Tabs value={value} onValueChange={(next) => onChange(next as V)} className="flex min-h-0 flex-1 flex-col">
    <TabsList aria-label={label} className="shrink-0">{tabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value}>{tab.label}{tab.badge}</TabsTrigger>)}</TabsList>
    {tabs.map((tab) => <TabsContent key={tab.value} value={tab.value} tabIndex={-1} className="min-h-0 flex-1 flex-col overflow-y-auto !pt-3 data-[state=active]:flex">{tab.content}</TabsContent>)}
  </Tabs>
}
