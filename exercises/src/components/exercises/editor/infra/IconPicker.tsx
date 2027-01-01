"use client"

import { unglue } from "@ui/i18n/shortWords"
import { SearchInput } from "@ui/table/search-input"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { ChevronDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { t } from "@/i18n/t"
import { TOPOLOGY_ICON_GROUPS, type TopologyIconKey } from "@/lib/topologyIcons"
import { cn } from "@/utils/cn"
import { TopologyGlyph } from "../../TopologyGlyph"

const nameOf = (key: TopologyIconKey) => t(`admin.exTopo.icon.${key}`)

/** The pictogram of a node: one of many (the chosen one has a filled dot), grouped, found by name. */
export function IconPicker({ value, onChange, disabled, ariaLabel, id }: {
  value: TopologyIconKey
  onChange: (key: TopologyIconKey) => void
  disabled: boolean
  ariaLabel: string
  id?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const wanted = query.trim().toLocaleLowerCase()
  const groups = TOPOLOGY_ICON_GROUPS
    .map((group) => ({ id: group.id, keys: (group.keys as readonly TopologyIconKey[]).filter((key) => !wanted || unglue(nameOf(key)).toLocaleLowerCase().includes(wanted) || key.includes(wanted)) }))
    .filter((group) => group.keys.length > 0)

  return <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setQuery("") }}>
    <PopoverTrigger asChild>
      <Button type="button" id={id} variant="outline" disabled={disabled} aria-label={ariaLabel} aria-haspopup="dialog" className="h-8 w-full justify-between font-normal pointer-coarse:h-11">
        <span className="flex min-w-0 items-center gap-2"><TopologyGlyph kind={value} className="h-5 w-5 shrink-0" /><span className="truncate">{nameOf(value)}</span></span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 opacity-60" />
      </Button>
    </PopoverTrigger>
    <PopoverContent aria-label={ariaLabel} className="flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-[min(30rem,calc(100vw-1.5rem))] flex-col gap-2 overflow-hidden">
      <SearchInput className="w-full flex-none lg:max-w-none" clearLabel={t("ui.table.searchClear")} autoFocus value={query} onChange={setQuery} label={t("admin.exTopo.icon.search")} />
      <div role="radiogroup" aria-label={ariaLabel} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
        {groups.length === 0 && <EmptyState kind="any" search compact message={t("admin.exTopo.icon.none")} />}
        {groups.map((group) => <div key={group.id} role="group" aria-label={t(`admin.exTopo.iconGroup.${group.id}`)}>
          <p aria-hidden="true" className="px-2 py-1 text-xs font-medium text-muted-foreground">{t(`admin.exTopo.iconGroup.${group.id}`)}</p>
          <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">
            {group.keys.map((key) => <button key={key} type="button" role="radio" aria-checked={key === value}
              className="flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary pointer-coarse:min-h-11"
              onClick={() => { onChange(key); setOpen(false) }}>
              <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", key === value && "bg-primary")} />
              <TopologyGlyph kind={key} className="h-5 w-5 shrink-0" />
              <span className="min-w-0 break-words">{nameOf(key)}</span>
            </button>)}
          </div>
        </div>)}
      </div>
    </PopoverContent>
  </Popover>
}
