"use client"

import Link from "next/link"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

export type LinkTab = { value: string; href: string; label: string }

/** The page tabs where every tab is an address of its own: the shared tabs, the triggers being links. */
export function LinkTabs({ label, value, tabs }: { label: string; value: string; tabs: readonly LinkTab[] }) {
  return <Tabs value={value} className="min-w-0 max-w-full">
    <TabsList aria-label={label}>
      {tabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value} asChild><Link href={tab.href}>{tab.label}</Link></TabsTrigger>)}
    </TabsList>
  </Tabs>
}
