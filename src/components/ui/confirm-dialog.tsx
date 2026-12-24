"use client"

import { useT } from "@/i18n/useT"
import * as React from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

// ds-v2 confirm dialog: a question as the title, one or two lines about the
// consequence, "Cancel" + the action. tone="danger" makes the action the
// solid danger button. Focus starts on "Cancel"; Esc and the backdrop
// cancel unless the action is running. Errors stay inside the dialog.
// A dialog whose action runs async (busy) must name the running action: busyLabel is required with busy.
type ConfirmBusy = { busy?: false; busyLabel?: string } | { busy: boolean; busyLabel: string }

export function ConfirmDialog({ open, onCancel, title, description, confirmLabel, busyLabel, cancelLabel, tone = "default", busy = false, disabled = false, error, onConfirm, children }: ConfirmBusy & {
  open: boolean
  onCancel: () => void
  title: string
  description?: React.ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: "default" | "danger"
  disabled?: boolean
  error?: React.ReactNode
  onConfirm: () => void
  children?: React.ReactNode
}) {
  const t = useT()
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  return <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onCancel() }}>
    <DialogContent className="max-w-md" onOpenAutoFocus={(event) => { event.preventDefault(); cancelRef.current?.focus() }}
      {...(description ? {} : { "aria-describedby": undefined })}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      {children}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button ref={cancelRef} type="button" variant="outline" disabled={busy} onClick={onCancel}>{cancelLabel ?? t("confirm.cancel")}</Button>
        <Button type="button" variant={tone === "danger" ? "destructive" : "default"} busy={busy} busyLabel={busyLabel ?? confirmLabel} disabled={disabled} onClick={onConfirm}>{confirmLabel}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
