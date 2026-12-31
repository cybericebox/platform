"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/utils/cn"

// What the shared wizard takes from this site: its dialog, its buttons and its colour classes.
export const wizardTone = { rule: "bg-border", current: "font-semibold text-foreground", other: "text-muted-foreground hover:text-foreground", mark: "border-border", error: "text-destructive", line: "border-border" }

const SIZE = { single: "max-h-[calc(100dvh-2rem)] max-w-xl", wide: "h-[calc(100dvh-3rem)] max-w-7xl", broad: "h-[min(calc(100dvh-2rem),33rem)] max-w-7xl", normal: "h-[min(calc(100dvh-2rem),40rem)] max-w-3xl" }

// A step that marks itself data-wizard-fit is as tall as what is on it.
const FIT = "has-[[data-wizard-fit]]:!h-auto has-[[data-wizard-fit]]:max-h-[calc(100dvh-3rem)]"

/** A click beside the dialog does not close it, so what is typed is not lost. */
export function WizardFrame({ title, nav, size, busy, onClose, children }: { title: string; nav: ReactNode; size: keyof typeof SIZE; busy: boolean; onClose: () => void; children: ReactNode }) {
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent aria-describedby={undefined} onInteractOutside={(event) => event.preventDefault()} className={cn("flex flex-col gap-0 overflow-hidden !p-0", SIZE[size], FIT)}>
      <DialogHeader className="shrink-0 space-y-3 border-b border-border px-6 pb-4 pt-5">
        <DialogTitle>{title}</DialogTitle>
        {nav}
      </DialogHeader>
      {children}
    </DialogContent>
  </Dialog>
}

export function WizardButton({ variant, submit, busy, busyLabel, disabled, onClick, children }: { variant?: "outline"; submit?: boolean; busy?: boolean; busyLabel?: string; disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  const type = submit ? "submit" : "button"
  return busyLabel === undefined
    ? <Button type={type} variant={variant} disabled={disabled} onClick={onClick}>{children}</Button>
    : <Button type={type} variant={variant} disabled={disabled} onClick={onClick} busy={!!busy} busyLabel={busyLabel}>{children}</Button>
}
