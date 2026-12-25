"use client"

import { Search } from "lucide-react"
import { Input } from "@/components/ui/input"

/** The search box of a table's toolbar. */
export function SearchInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <span className="relative min-w-[min(100%,14rem)] flex-1 lg:max-w-xs">
    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    <Input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} aria-label={label} className="pl-9" />
  </span>
}
