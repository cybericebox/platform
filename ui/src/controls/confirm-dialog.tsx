"use client"

import { useT } from "@host/i18n/useT"
import * as React from "react"

import { Button } from "@host/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog"

// ds-v2 confirm dialog: a question as the title, one or two lines about the
// consequence, “Cancel” + the action. tone="danger" makes the action the
// solid danger button. Focus starts on “Cancel”; Esc and the backdrop
// cancel unless the action is running. Errors stay inside the dialog. While busy the action
// shows the crest and busyLabel (“Deleting”), so the operation is named.
export function ConfirmDialog({ open, onCancel, title, description, confirmLabel, busyLabel, cancelLabel, tone = "default", busy = false, disabled = false, error, onConfirm, onCloseAutoFocus, surfaceClassName, bodyClassName, children }: {
  open: boolean
  onCancel: () => void
  title: string
  description?: React.ReactNode
  confirmLabel: string
  busyLabel?: string
  cancelLabel?: string
  tone?: "default" | "danger"
  busy?: boolean
  disabled?: boolean
  error?: React.ReactNode
  onConfirm: () => void
  onCloseAutoFocus?: (event: Event) => void
  /** Opt-in bounded composition; ordinary confirmations keep their existing layout. */
  surfaceClassName?: string
  bodyClassName?: string
  children?: React.ReactNode
}) {
  const t = useT()
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  return <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onCancel() }}>
    <DialogContent className={surfaceClassName ?? "max-w-md"} onCloseAutoFocus={onCloseAutoFocus} onOpenAutoFocus={(event) => { event.preventDefault(); cancelRef.current?.focus() }}
      {...(description ? {} : { "aria-describedby": undefined })}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      {bodyClassName ? <ConfirmBody className={bodyClassName} error={error}>{children}</ConfirmBody> : <>{children}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</>}
      <DialogFooter>
        <Button ref={cancelRef} type="button" variant="outline" disabled={busy} onClick={onCancel}>{cancelLabel ?? t("confirm.cancel")}</Button>
        <Button type="button" variant={tone === "danger" ? "destructive" : "default"} busy={busy} busyLabel={busyLabel ?? confirmLabel} disabled={disabled} onClick={onConfirm}>{confirmLabel}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function ConfirmBody({ className, error, children }: { className: string; error?: React.ReactNode; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const body = ref.current
    if (!body) return
    const update = () => body.nextElementSibling?.toggleAttribute("data-overflow", body.scrollHeight > body.clientHeight + 1)
    if (typeof ResizeObserver === "undefined") { update(); return }
    const observer = new ResizeObserver(update)
    observer.observe(body)
    if (body.firstElementChild) observer.observe(body.firstElementChild)
    update()
    return () => observer.disconnect()
  }, [])
  React.useEffect(() => {
    const body = ref.current
    if (!body) return
    body.nextElementSibling?.toggleAttribute("data-overflow", body.scrollHeight > body.clientHeight + 1)
    if (error) body.scrollTop = 0
  }, [children, error])
  return <div ref={ref} className={className}>{error && <p role="alert" className="mb-4 text-[13px] leading-normal text-[var(--ib-danger)] [overflow-wrap:anywhere]">{error}</p>}{children}</div>
}
