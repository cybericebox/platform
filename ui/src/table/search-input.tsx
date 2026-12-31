"use client"

import { useRef, type KeyboardEventHandler } from "react"
import { Search, X } from "lucide-react"
import { Input } from "@host/components/ui/input"
import { cn } from "@host/utils/cn"

/**
 * The search box of a table's toolbar, and of a long drop-down list. `clearLabel` names our own clear button, shown
 * once something is typed, in place of the browser's cross.
 */
export function SearchInput({ value, onChange, label, clearLabel, autoFocus, onKeyDown, className }: {
  value: string; onChange: (value: string) => void; label: string
  clearLabel?: string; autoFocus?: boolean; onKeyDown?: KeyboardEventHandler<HTMLInputElement>; className?: string
}) {
  const box = useRef<HTMLSpanElement>(null)
  return <span ref={box} className={cn("relative block min-w-[min(100%,14rem)] flex-1 lg:max-w-xs", className)}>
    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-(--ib-dim)" />
    <Input type="search" autoFocus={autoFocus} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} placeholder={label} aria-label={label}
      className={clearLabel ? "w-full pl-9! pr-9! outline-none! [&::-webkit-search-cancel-button]:appearance-none" : "pl-9"} />
    {clearLabel && value && <button type="button" aria-label={clearLabel} onClick={() => { onChange(""); box.current?.querySelector("input")?.focus() }}
      className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent p-0 text-(--ib-dim) hover:text-(--ib-ink)">
      <X aria-hidden="true" className="h-4 w-4" />
    </button>}
  </span>
}
