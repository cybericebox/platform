"use client"

import React, { createContext, use, useEffect } from "react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { t } from "@/i18n/t"

export const ROW_KEYS = ["email", "password", "passkeys", "second-factor", "google"] as const
export type RowKey = (typeof ROW_KEYS)[number]

export const rowId = (key: RowKey) => `security-${key}`

export const SecurityRowsContext = createContext<{
  open: RowKey | null
  /** The open row runs a request: no row button may collapse it until the answer is back. */
  locked: boolean
  toggle: (key: RowKey) => void
  show: (key: RowKey) => void
  setBusy: (key: RowKey, busy: boolean) => void
}>({ open: null, locked: false, toggle: () => {}, show: () => {}, setBusy: () => {} })

export const useSecurityRows = () => use(SecurityRowsContext)

/** Every row button: one right column, one width. */
export const ROW_BUTTON_CLASS = "w-32 px-2 sm:w-36"

/**
 * One row of "Sign-in and security": the title, its state in dim text and one button. A row with children opens them
 * under its header line; they stay mounted while closed, so typed text survives a collapse.
 */
export function SecurityRow({
  rowKey,
  title,
  state,
  toggleLabel,
  action,
  busy = false,
  note,
  children,
  ref,
}: {
  rowKey: RowKey
  title: string
  /** undefined while the state is still loading. */
  state: React.ReactNode
  /** The verb of the button that opens the children. */
  toggleLabel?: string
  /** The button of a row that does not open. */
  action?: React.ReactNode
  busy?: boolean
  /** Messages under the header line, visible without opening. */
  note?: React.ReactNode
  children?: React.ReactNode
  ref?: React.Ref<HTMLLIElement>
}) {
  const { open, locked, toggle, setBusy } = useSecurityRows()
  const expanded = open === rowKey
  useEffect(() => {
    setBusy(rowKey, busy)
    return () => setBusy(rowKey, false)
  }, [rowKey, busy, setBusy])
  const titleId = `${rowId(rowKey)}-title`
  const panelId = `${rowId(rowKey)}-panel`

  return (
    <li id={rowId(rowKey)} ref={ref} tabIndex={-1} className="scroll-mt-20 p-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action sm:px-6">
      <div className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-semibold text-ink">{title}</h3>
          <div className="mt-0.5 flex min-h-4 flex-wrap items-center gap-x-2 text-xs text-dim [overflow-wrap:anywhere]">
            {state === undefined ? <Spinner size="sm" className="h-4" /> : state}
          </div>
        </div>
        {toggleLabel === undefined ? action : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={ROW_BUTTON_CLASS}
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-describedby={titleId}
            disabled={locked}
            onClick={() => toggle(rowKey)}
          >
            {expanded ? t("profile.rows.collapse") : toggleLabel}
          </Button>
        )}
      </div>
      {note}
      {toggleLabel !== undefined && (
        <div id={panelId} role="group" aria-labelledby={titleId} hidden={!expanded} className="space-y-4 pt-4">
          {children}
        </div>
      )}
    </li>
  )
}
