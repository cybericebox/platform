"use client"

import {unglue} from "@ui/i18n/shortWords"
import type { SignKind } from "./empty-sign"
import { useCallback, useId, useRef, useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@host/utils/cn"
import { SearchInput } from "../table/search-input"
import { EmptyState } from "@host/components/ui/empty-state"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
} from "./dropdown-menu"
import { FIELD_GAP } from "./popup"

export interface SelectMenuOption {
  value: string
  label: string
  description?: string
  unavailable?: boolean
  // A few muted words at the right of the row (where it belongs); cut when long, whole in the title.
  hint?: string
  disabled?: boolean
  // Why a disabled option cannot be chosen: shown beside it.
  disabledReason?: string
  // Names the block the option belongs to; consecutive options of one group share one heading.
  group?: string
  // Replaces the row's text.
  content?: ReactNode
  // Replaces the label in the closed trigger.
  triggerContent?: ReactNode
}

export interface SelectMenuProps {
  value: string
  onChange: (value: string) => void
  options: SelectMenuOption[]
  disabled?: boolean
  placeholder?: string
  className?: string
  ariaLabel?: string
  compactChevron?: boolean
  menuClassName?: string
  // "default" is the filled trigger.
  triggerVariant?: "outline" | "default"
  // A line above the options (not an option).
  menuHeader?: ReactNode
  // Shown in the open menu when there is nothing to choose.
  emptyLabel?: string
  // What the list holds, for the sign of its empty state.
  kind?: SignKind
  // A name inside the trigger before the value, so a row of filters needs no labels.
  prefix?: string
  portalled?: boolean
  modal?: boolean
  sideOffset?: number
  id?: string
  // A long list: a search field stands over the options and narrows them by their labels.
  search?: { label: string; emptyLabel: string; clearLabel: string }
  "aria-labelledby"?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
  "aria-required"?: boolean
}

// The one look of a closed list on every site; the colours are the site's tokens.
export const SELECT_TRIGGER = "admin-tap inline-flex h-8 pointer-coarse:h-11 min-w-0 cursor-pointer items-center justify-between whitespace-nowrap rounded-(--ib-control-r) border border-(--ib-line) bg-(--ib-surface) px-3 py-1 text-[length:var(--ib-control-fs)] font-normal transition-colors hover:border-(--ib-dim) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ib-action) focus-visible:ring-offset-2 aria-invalid:border-(--ib-danger) disabled:pointer-events-none disabled:opacity-65"

// The one single-choice list: a radio group in a menu.
export function SelectMenu({ value, onChange, options, disabled, placeholder, className, ariaLabel, compactChevron = false, triggerVariant = "outline", menuClassName, menuHeader, emptyLabel, kind = "any", prefix, portalled = true, modal = true, sideOffset = FIELD_GAP, id, search, "aria-labelledby": labelledBy, "aria-describedby": describedBy, "aria-invalid": invalid, "aria-required": required }: SelectMenuProps) {
  const selected = options.find((o) => o.value === value)
  const valueId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Inside a native <dialog> (top layer) the menu must render in it, or it opens behind the dialog.
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [query, setQuery] = useState("")
  // The open list starts on the chosen item (on the first when nothing is chosen) and shows it. A search field keeps
  // the focus for itself. One function for the life of the list, so typing and new data never move the focus again.
  const searching = !!search
  const startOnChosen = useCallback((menu: HTMLDivElement | null) => {
    if (!menu) return
    // After the menu's own focusing of its first item.
    setTimeout(() => {
      const item = menu.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
      if (!item) return
      if (!searching) item.focus()
      item.scrollIntoView?.({ block: "nearest" })
    }, 0)
  }, [searching])
  const wanted = query.trim().toLocaleLowerCase()
  const listed = search && wanted ? options.filter((o) => unglue(o.label).toLocaleLowerCase().includes(wanted)) : options
  // The name stays the field label; the chosen option is announced as the description (an aria-label alone would hide it).
  const described = [describedBy, selected ? valueId : undefined].filter(Boolean).join(" ") || undefined
  return (
    <DropdownMenu modal={modal} onOpenChange={(open) => { if (!open) return setQuery("")
      // A screen shown full screen draws nothing outside itself, as a native <dialog> in the top layer.
      const full = document.fullscreenElement as HTMLElement | null
      setContainer(triggerRef.current?.closest("dialog") ?? (full?.contains(triggerRef.current) ? full : null)) }}>
      <DropdownMenuTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          id={id}
          aria-label={labelledBy ? undefined : ariaLabel}
          aria-labelledby={labelledBy}
          aria-describedby={described}
          aria-invalid={invalid || undefined}
          aria-required={required}
          disabled={disabled}
          className={cn(SELECT_TRIGGER, triggerVariant === "default" && "border-(--ib-action) bg-(--ib-action) text-(--ib-on-action) hover:bg-(--ib-action-hover)", className)}
        >
          <span id={valueId} className={cn("truncate", !selected && "text-(--ib-faint)", selected?.unavailable && "text-(--ib-danger)")}>{prefix && <span className="text-(--ib-dim)">{prefix}: </span>}{selected ? (selected.triggerContent ?? selected.label) : (placeholder ?? "")}</span>
          <ChevronDown aria-hidden="true" className={cn(compactChevron ? "ml-1" : "ml-2", "h-4 w-4 shrink-0 opacity-60")} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent ref={startOnChosen} align="start" portalled={portalled} container={container} sideOffset={sideOffset} className={cn("ib-field-popup min-w-[var(--radix-dropdown-menu-trigger-width)]", menuClassName)}>
        {menuHeader && <div className="mb-1 border-b border-(--ib-line) px-2.5 py-2 text-xs leading-snug text-(--ib-dim)">{menuHeader}</div>}
        {search && <div className="sticky top-0 z-10 bg-(--ib-surface) p-1">
          <SearchInput autoFocus className="block w-full lg:max-w-none" value={query} onChange={setQuery} label={search.label} clearLabel={search.clearLabel}
            // Letters belong to the field, not to the type-ahead of the menu.
            onKeyDown={(event) => { if (event.key !== "Escape" && event.key !== "ArrowDown" && event.key !== "Tab") event.stopPropagation() }} />
        </div>}
        {search && options.length > 0 && listed.length === 0 && <EmptyState compact search kind={kind} className="ib-select-nothing" message={search.emptyLabel} />}
        {options.length === 0 && emptyLabel && <EmptyState compact kind={kind} message={emptyLabel} />}
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {listed.flatMap((o, index) => {
            const text = o.content ?? (o.description ? <span className="flex min-w-0 flex-col gap-0.5 py-0.5">
              <span className="whitespace-nowrap">{o.label}</span>
              <span className="whitespace-normal text-xs leading-snug text-(--ib-dim)">{o.description}</span>
            </span> : o.hint ? <span className="flex w-full min-w-0 items-center justify-between gap-3">
              <span className="min-w-0 truncate">{o.label}</span>
              <span data-overflow-tip={o.hint} className="ib-select-hint max-w-40 shrink-0 truncate text-xs text-(--ib-dim)">{o.hint}</span>
            </span> : <span>{o.label}</span>)
            const item = <DropdownMenuRadioItem key={o.value} value={o.value} disabled={o.disabled} className={o.unavailable ? "text-(--ib-danger) focus:text-(--ib-danger)" : undefined}>{text}</DropdownMenuRadioItem>
            return [
              o.group && o.group !== listed[index - 1]?.group ? <DropdownMenuLabel key={`group:${o.group}`} className="ib-select-group text-xs font-semibold text-(--ib-dim)">{o.group}</DropdownMenuLabel> : null,
              o.disabled && o.disabledReason
                ? <div key={o.value} className="flex items-center gap-2" aria-label={`${o.label}. ${o.disabledReason}`}>{item}<small className="min-w-0 flex-1 text-xs leading-snug text-(--ib-dim)">{o.disabledReason}</small></div>
                : item,
            ]
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
