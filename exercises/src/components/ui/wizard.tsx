"use client"

import { useT } from "@/i18n/useT"
import { useState, type ReactNode } from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/utils/cn"

export type WizardStep = {
  key: string
  title: string
  /** Shown instead of the place in the row: "2.1" for a part of a step. */
  number?: string
  content: ReactNode
  /** False keeps the person on the step (the step shows its own field errors). */
  check?: () => boolean
}

/**
 * Creating an object step by step: the steps stay on top, the buttons at the bottom, only the step scrolls. Nothing is
 * created before the last button. A click beside the dialog does not close it, so what is typed is not lost.
 */
export function Wizard({ title, steps, submitLabel, busy, busyLabel, error, wide, broad, extra, at: sent, onSubmit, onClose }: {
  title: string
  steps: readonly WizardStep[]
  submitLabel: string
  busy: boolean
  busyLabel: string
  error?: string | null
  /** Room for an editor with its preview. */
  wide?: boolean
  /** The full width, no taller than an ordinary wizard: fields side by side. */
  broad?: boolean
  /** A rare action beside Cancel. */
  extra?: ReactNode
  /** Opens this step when it changes (a refusal that came after the last button). */
  at?: string
  /** Resolves to the key of the step to go back to when the server refused what is entered there. */
  onSubmit: () => Promise<string | void>
  onClose: () => void
}) {
  const t = useT()
  const [at, setAt] = useState(0)
  const [seen, setSeen] = useState(sent)
  if (sent !== seen) {
    setSeen(sent)
    const index = steps.findIndex((s) => s.key === sent)
    if (index >= 0) setAt(index)
  }
  const step = steps[at]
  const last = at === steps.length - 1

  /** Forward only over steps that are filled in; back at any time. */
  function go(to: number) {
    for (let i = at; i < to; i += 1) if (steps[i].check?.() === false) { setAt(i); return }
    setAt(to)
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!last) { go(at + 1); return }
    if (step.check?.() === false) return
    const back = await onSubmit()
    const index = back ? steps.findIndex((s) => s.key === back) : -1
    if (index >= 0) setAt(index)
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent aria-describedby={undefined} onInteractOutside={(event) => event.preventDefault()}
      className={cn("flex flex-col gap-0 overflow-hidden !p-0", steps.length === 1 ? "max-h-[calc(100dvh-2rem)] max-w-xl" : wide ? "h-[calc(100dvh-3rem)] max-w-7xl" : broad ? "h-[min(calc(100dvh-2rem),33rem)] max-w-7xl" : "h-[min(calc(100dvh-2rem),40rem)] max-w-3xl")}>
      <DialogHeader className="shrink-0 space-y-3 border-b border-border px-6 pb-4 pt-5">
        <DialogTitle>{title}</DialogTitle>
        {steps.length > 1 && <ol aria-label={t("ui.wizard.steps")} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {steps.map((s, i) => <li key={s.key} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden="true" className="h-px w-6 bg-border max-sm:hidden" />}
            <button type="button" disabled={busy} aria-current={i === at ? "step" : undefined} onClick={() => go(i)}
              className={cn("inline-flex items-center gap-2 rounded px-1 py-0.5", i === at ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground")}>
              <span aria-hidden="true" className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1 text-xs", i === at ? "border-[var(--ib-action)] text-[var(--ib-action)]" : "border-border")}>
                {i < at ? <Check className="h-3 w-3" /> : s.number ?? i + 1}</span>
              {s.title}
            </button>
          </li>)}
        </ol>}
      </DialogHeader>
      <form noValidate onSubmit={(event) => void submit(event)} onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "search") event.preventDefault() }} className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">{step.content}</div>
        {error && <p role="alert" className="shrink-0 px-6 pb-3 text-sm text-destructive">{error}</p>}
        <div className="flex shrink-0 items-center gap-2 border-t border-border bg-[var(--ib-table-head)] px-6 py-3">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
          {extra}
          <span className="ml-auto flex gap-2">
            {at > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => setAt(at - 1)}>{t("ui.wizard.back")}</Button>}
            <Button type="submit" busy={busy} busyLabel={busyLabel}>{last ? submitLabel : t("ui.wizard.next")}</Button>
          </span>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
