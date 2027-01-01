"use client"

import { ownEscape } from "@ui/controls/own-escape"
import { useT } from "@/i18n/useT"
import { useId, useState, useRef, useLayoutEffect, type Ref } from "react"
import { createPortal } from "react-dom"
import { keepOwnScroll } from "@ui/controls/keep-own-scroll"
import { X } from "lucide-react"
import { cn } from "@/utils/cn"

/**
 * TagInput — chip input for a list of strings (task tags, catalog filter).
 * Enter/comma/blur adds a chip, Backspace on an empty field removes the last one.
 */
export function TagInput({
  value,
  onChange,
  disabled,
  placeholder,
  className,
  inputRef,
  id,
  draftValue,
  onDraftValueChange,
  suggestions,
  createLabel,
  serverMatched = false,
  onFocusChange,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
}: {
  value: string[]
  onChange: (v: string[]) => void
  disabled?: boolean
  placeholder?: string
  className?: string
  inputRef?: Ref<HTMLInputElement>
  "aria-describedby"?: string
  "aria-invalid"?: boolean
  id?: string
  draftValue?: string
  onDraftValueChange?: (value: string) => void
  suggestions?: { Tag: string; Count: number }[]
  /** The suggestions are already the answer for the typed text (the server also matches synonyms and topics). */
  serverMatched?: boolean
  /** Label of the «new tag» row that ends the list when the typed text is not an existing tag. */
  createLabel?: (tag: string) => string
  /** The field gained or lost focus: the owner loads the list of existing tags on the first focus. */
  onFocusChange?: (focused: boolean) => void
}) {
  const t = useT()
  const [focused, setFocused] = useState(false)
  const [internalDraft, setInternalDraft] = useState("")
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false)
  const listId = useId()
  const anchor = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number; width: number; maxHeight: number; above: boolean } | null>(null)
  const draft = draftValue ?? internalDraft
  const setDraft = onDraftValueChange ?? setInternalDraft
  // An empty field in focus lists the existing tags (most used first); typing narrows the list to the tags that start with it.
  const typed = draft.trim().toLocaleLowerCase()
  const matchingSuggestions = suggestions?.filter(({ Tag }) =>
    (typed ? serverMatched || Tag.toLocaleLowerCase().startsWith(typed) : focused) &&
    !value.some((selected) => selected.toLocaleLowerCase() === Tag.toLocaleLowerCase())) ?? []
  const canCreate = Boolean(createLabel && typed && !value.some((selected) => selected.toLocaleLowerCase() === typed) &&
    !suggestions?.some(({ Tag }) => Tag.toLocaleLowerCase() === typed))
  // The «new tag» row is the last option; its index is matchingSuggestions.length.
  const optionCount = matchingSuggestions.length + (canCreate ? 1 : 0)
  const showSuggestions = !suggestionsDismissed && (focused || typed !== "") && optionCount > 0

  useLayoutEffect(() => {
    if (!showSuggestions) return
    const place = () => {
      const rect = anchor.current?.getBoundingClientRect()
      if (!rect) return
      const below = window.innerHeight - rect.bottom - 12
      const above = rect.top - 12
      const useAbove = below < 208 && above > below
      setPosition({ left: Math.max(8, rect.left), top: useAbove ? rect.top - 8 : rect.bottom + 8,
        width: Math.min(rect.width, window.innerWidth - 16), maxHeight: Math.max(40, Math.min(208, useAbove ? above : below)), above: useAbove })
    }
    place()
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true) }
  }, [showSuggestions])

  function commit(selectedTag?: string) {
    const tag = (selectedTag ?? draft).trim()
    setDraft("")
    setActiveSuggestion(-1)
    setSuggestionsDismissed(false)
    if (!tag || value.some((selected) => selected.toLocaleLowerCase() === tag.toLocaleLowerCase())) return
    onChange([...value, tag])
  }

  return (
    <div ref={anchor} className="relative min-w-0">
    <div className={cn("flex min-h-8 flex-wrap items-center gap-1.5 rounded-md border border-border bg-card px-2 py-[3px] max-md:min-h-11 pointer-coarse:min-h-11 focus-within:border-[var(--ib-action)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--ib-action)]", className)}>
      {value.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-0.5 rounded-[4px] bg-border py-0 pl-2 pr-0.5 text-sm text-foreground"
        >
          {tag}
          {disabled ? <span className="pr-1.5" /> : (
            <button type="button" aria-label={t("admin.ex.tag.remove", { tag })} onClick={() => onChange(value.filter((x) => x !== tag))}
              className="inline-flex h-6 w-6 items-center justify-center rounded-sm hover:bg-[var(--ib-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ib-action)]">
              <X aria-hidden="true" className="h-3.5 w-3.5 opacity-70" />
            </button>
          )}
        </span>
      ))}
      <input
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        ref={inputRef}
        value={draft}
        disabled={disabled}
        {...(showSuggestions ? ownEscape : {})}
        role={suggestions ? "combobox" : undefined}
        aria-autocomplete={suggestions ? "list" : undefined}
        aria-expanded={suggestions ? showSuggestions : undefined}
        aria-controls={showSuggestions ? listId : undefined}
        aria-activedescendant={showSuggestions && activeSuggestion >= 0 ? `${listId}-${activeSuggestion}` : undefined}
        onChange={(e) => { setDraft(e.target.value); setActiveSuggestion(-1); setSuggestionsDismissed(false) }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && showSuggestions) {
            e.preventDefault()
            setActiveSuggestion((current) => (current + 1) % optionCount)
            return
          }
          if (e.key === "ArrowUp" && showSuggestions) {
            e.preventDefault()
            setActiveSuggestion((current) => current <= 0 ? optionCount - 1 : current - 1)
            return
          }
          if (e.key === "Escape" && showSuggestions) {
            e.preventDefault()
            setSuggestionsDismissed(true)
            setActiveSuggestion(-1)
            return
          }
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault()
            commit(e.key === "Enter" && showSuggestions && activeSuggestion >= 0
              ? matchingSuggestions[activeSuggestion]?.Tag : undefined)
          }
          if (e.key === "Backspace" && draft === "" && value.length > 0) {
            onChange(value.slice(0, -1))
          }
        }}
        onFocus={() => { setFocused(true); setSuggestionsDismissed(false); onFocusChange?.(true) }}
        onBlur={() => { setFocused(false); onFocusChange?.(false); commit() }}
        placeholder={disabled ? undefined : placeholder ?? t("admin.ex.tagHint")}
        className="!min-h-0 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-placeholder"
      />
    </div>
    {showSuggestions && position && createPortal(<div id={listId} role="listbox" {...keepOwnScroll({})} style={{ left: position.left, top: position.top, width: position.width, maxHeight: position.maxHeight, transform: position.above ? "translateY(-100%)" : undefined }} className="fixed z-(--ib-z-popover) overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 text-popover-foreground">
      {matchingSuggestions.map(({ Tag, Count }, index) => <div key={Tag} id={`${listId}-${index}`} role="option" aria-selected={activeSuggestion === index}
        onPointerDown={(event) => { event.preventDefault(); commit(Tag) }}
        className={cn("flex cursor-pointer items-center justify-between gap-3 rounded px-2 py-1.5 text-sm hover:bg-[var(--ib-hover)]", activeSuggestion === index && "bg-[var(--ib-soft)]")}
      ><span>{Tag}</span>{Count > 0 && <span className="text-xs text-muted-foreground">· {Count}</span>}</div>)}
      {canCreate && createLabel && <div id={`${listId}-${matchingSuggestions.length}`} role="option" aria-selected={activeSuggestion === matchingSuggestions.length}
        onPointerDown={(event) => { event.preventDefault(); commit() }}
        className={cn("flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-[var(--ib-hover)]", matchingSuggestions.length > 0 && "border-t border-border", activeSuggestion === matchingSuggestions.length && "bg-[var(--ib-soft)]")}
      >{createLabel(draft.trim())}</div>}
    </div>, document.body)}
    </div>
  )
}
