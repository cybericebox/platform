"use client"

import type { ReactNode } from "react"
import { useT } from "@host/i18n/useT"
import { EmptyState } from "@host/components/ui/empty-state"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import type { SignKind } from "../controls/empty-sign"

/** Where the values of a filter are told apart from having none: still coming, or not come at all. */
export type OptionsState = { loading?: boolean; failed?: { cause: unknown; retry: () => void } }

/**
 * The place of a list inside a filter's popover. A long list keeps its height whatever the search leaves, and so do
 * loading and a failed load, so the menu never jumps; the three states stand in its middle.
 */
export function ListArea({ tall, loading, failed, empty, emptyText, kind, children }: OptionsState & { tall: boolean; empty: boolean; emptyText: string; /** What the values are; a plain magnifier where the thing has no sign of its own. */ kind?: SignKind; children: ReactNode }) {
  const t = useT()
  return <div data-list-area className={tall || loading || failed ? "flex h-64 flex-col" : "flex flex-col"}>
    {failed ? <LoadError compact className="flex-1" message={t("ui.table.valuesError")} error={failed.cause} onRetry={failed.retry} />
      : loading ? <LoadingArea compact className="flex-1" />
      : empty ? <EmptyState compact search kind={kind ?? "any"} className="flex-1" message={emptyText} />
      : children}
  </div>
}
