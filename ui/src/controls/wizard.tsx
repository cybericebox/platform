"use client"

import { useT } from "@host/i18n/useT"
import { useRef, useState, type ReactNode } from "react"
import { Check } from "lucide-react"
import { cn } from "@host/utils/cn"
import { ConfirmDialog } from "@host/components/ui/confirm-dialog"
import { WizardButton, WizardFrame, wizardTone as tone } from "@host/components/ui/wizard-frame"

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
export function Wizard({ title, steps, submitLabel, busy, busyLabel, error, wide, broad, narrow, onBack, extra, dialogs, at: sent, dirty, onSubmit, onClose }: {
  title: string
  steps: readonly WizardStep[]
  submitLabel: string
  busy: boolean
  busyLabel: string
  /** Something was entered: closing the wizard asks first. */
  dirty: boolean
  error?: string | null
  /** Room for an editor with its preview. */
  wide?: boolean
  /** The full width, no taller than an ordinary wizard: fields side by side. */
  broad?: boolean
  /** A narrow window as tall as its step: one column of fields. */
  narrow?: boolean
  /** «Back» on the first step: where the person came from, outside the wizard. */
  onBack?: () => void
  /** A rare action beside Cancel. */
  extra?: ReactNode
  /** Windows opened from the steps: inside the dialog, so they stack over it and keep its focus. */
  dialogs?: ReactNode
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
  const [asking, setAsking] = useState(false)
  const close = () => { if (dirty) setAsking(true); else onClose() }
  const step = steps[at]
  const last = at === steps.length - 1

  // A refused step shows its errors beside the fields; the keyboard goes to the first of them.
  const form = useRef<HTMLFormElement>(null)
  // With no field to blame the keyboard goes back to the button that was pressed: it was disabled while busy.
  const showError = () => setTimeout(() => {
    const field = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    const target = field?.matches("input,textarea,select,button") ? field : field?.querySelector<HTMLElement>("input,textarea,select,button")
    const button = form.current?.querySelector<HTMLElement>('button[type="submit"]')
    ;(target ?? button)?.focus()
  }, 0)

  /** Forward only over steps that are filled in; back at any time. */
  function go(to: number) {
    for (let i = at; i < to; i += 1) if (steps[i].check?.() === false) { setAt(i); showError(); return }
    setAt(to)
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!last) { go(at + 1); return }
    if (step.check?.() === false) { showError(); return }
    const back = await onSubmit()
    const index = back ? steps.findIndex((s) => s.key === back) : -1
    if (index >= 0) setAt(index)
    // Refused: to the field on the step shown now, else to the button.
    if (form.current?.isConnected) showError()
  }

  const nav = steps.length > 1 && <ol aria-label={t("ui.wizard.steps")} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
    {steps.map((s, i) => <li key={s.key} className="flex items-center gap-2">
      {i > 0 && <span aria-hidden="true" className={cn("h-px w-6 max-sm:hidden", tone.rule)} />}
      <button type="button" disabled={busy} aria-current={i === at ? "step" : undefined} onClick={() => go(i)}
        className={cn("inline-flex items-center gap-2 rounded px-1 py-0.5", i === at ? tone.current : tone.other)}>
        <span aria-hidden="true" className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1 text-xs", i === at ? "border-[var(--ib-action)] text-[var(--ib-action)]" : tone.mark)}>
          {i < at ? <Check className="h-3 w-3" /> : s.number ?? i + 1}</span>
        {s.title}
      </button>
    </li>)}
  </ol>

  // The dialog and its buttons are the site's own; the steps and the way through them are the same everywhere.
  return <WizardFrame title={title} nav={nav} size={narrow || steps.length === 1 ? "single" : wide ? "wide" : broad ? "broad" : "normal"} busy={busy} onClose={close}>
    <form ref={form} method="post" noValidate onSubmit={(event) => void submit(event)} onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "search") event.preventDefault() }} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">{step.content}</div>
      {error && <p role="alert" className={cn("shrink-0 px-6 pb-3 text-sm", tone.error)}>{error}</p>}
      <div className={cn("flex shrink-0 flex-wrap items-center gap-2 border-t bg-[var(--ib-table-head)] px-6 py-3", tone.line)}>
        <WizardButton variant="outline" disabled={busy} onClick={close}>{t("ui.wizard.cancel")}</WizardButton>
        {extra}
        <span className="ml-auto flex gap-2">
          {(at > 0 || onBack) && <WizardButton variant="outline" disabled={busy} onClick={() => { if (at > 0) setAt(at - 1); else onBack?.() }}>{t("ui.wizard.back")}</WizardButton>}
          <WizardButton submit busy={busy} busyLabel={busyLabel}>{last ? submitLabel : t("ui.wizard.next")}</WizardButton>
        </span>
      </div>
    </form>
    {dialogs}
    <ConfirmDialog open={asking} tone="danger" title={t("ui.wizard.discard.title")} description={t("ui.wizard.discard.body")} confirmLabel={t("ui.wizard.discard.confirm")}
      busyLabel={t("ui.wizard.discard.confirm")} onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); onClose() }} />
  </WizardFrame>
}
