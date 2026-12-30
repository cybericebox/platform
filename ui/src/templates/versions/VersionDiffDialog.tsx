"use client"

import { useEffect, useRef, useState } from "react"
import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import { EmptyState } from "@host/components/ui/empty-state"
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@ui/controls/dialog"
import type { DiffLine } from "./templateDiff"

/**
 * The change from a version to the one being edited: what the version has that the current one lacks (removed) and the
 * other way round (added). `load` reads both versions; it is asked again when `versionId` changes.
 */
export function VersionDiffDialog({ versionId, load, onClose }: { versionId: string | null; load: (versionId: string) => Promise<DiffLine[]>; onClose: () => void }) {
  const t = useT()
  const [state, setState] = useState<{ key: string; lines?: DiffLine[]; error?: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const key = `${versionId}|${attempt}`
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load })

  useEffect(() => {
    if (!versionId) return
    let active = true
    loadRef.current(versionId).then((lines) => { if (active) setState({ key, lines }) }).catch((error) => { if (active) setState({ key, error }) })
    return () => { active = false }
  }, [versionId, key])

  const ready = state?.key === key ? state : null
  const changed = ready?.lines?.some((line) => line.kind !== "same")
  return <Dialog open={versionId !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader><DialogTitle>{t("ui.tpl.versions.diffTitle")}</DialogTitle></DialogHeader>
      <p className="text-xs text-(--ib-dim)">{t("ui.tpl.versions.legend")}</p>
      <div className="min-h-40 max-h-[60dvh] overflow-auto rounded-md border border-(--ib-line)">
        {!ready ? <LoadingArea compact label={t("ui.tpl.versions.loading")} />
          : ready.error ? <LoadError message={t("ui.tpl.versions.diffLoadError")} error={ready.error} compact onRetry={() => setAttempt((n) => n + 1)} />
          : !changed ? <EmptyState picture="doc" message={t("ui.tpl.versions.same")} />
          : <ul className="font-mono text-xs">{ready.lines!.map((line, index) => <li key={index} data-kind={line.kind}
            className={`flex gap-2 whitespace-pre-wrap break-words px-3 py-1 ${line.kind === "removed" ? "bg-[var(--ib-danger-bg)] text-[var(--ib-danger)]" : line.kind === "added" ? "bg-[var(--ib-ok-bg)] text-(--ib-ink)" : "text-(--ib-dim)"}`}>
            <span aria-hidden="true" className="w-3 shrink-0">{line.kind === "removed" ? "−" : line.kind === "added" ? "+" : ""}</span>
            <span className="sr-only">{t(`ui.tpl.versions.line.${line.kind}`)}: </span>{line.text}</li>)}</ul>}
      </div>
      <DialogFooter><DialogClose asChild><Button variant="outline">{t("ui.tpl.versions.close")}</Button></DialogClose></DialogFooter>
    </DialogContent>
  </Dialog>
}
