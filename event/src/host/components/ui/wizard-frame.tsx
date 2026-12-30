"use client"

import { type ReactNode } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { EventButton } from "@/components/ui/EventButton"
import { useT } from "@/i18n/useT"
import "@/components/event/manage/eventModal.css"
import "./wizard-frame.css"

// What the shared wizard takes from the event site: the same Radix modal as the organiser dialogs (its menus, lists
// and confirmations open above it), the ds buttons and the event's colours.
export const wizardTone = { rule: "bg-(--ib-line)", current: "font-semibold text-(--ib-ink)", other: "text-(--ib-dim) hover:text-(--ib-ink)", mark: "border-(--ib-line)", error: "text-(--ib-danger)", line: "border-(--ib-line)" }

export function WizardFrame({ title, nav, size, busy, onClose, children }: { title: string; nav: ReactNode; size: "single" | "wide" | "broad" | "normal"; busy: boolean; onClose: () => void; children: ReactNode }) {
  const t = useT()
  // A click beside the dialog does not close it, so what is typed is not lost. Esc in a window opened from a step
  // closes that window only.
  return <DialogPrimitive.Root open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="ib-modal-backdrop event-modal-backdrop">
        <DialogPrimitive.Content data-event-modal="" aria-describedby={undefined} className={`ib-modal event-wizard event-wizard--${size}`}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            const nested = event.target instanceof Element ? event.target.closest("dialog[open]") : null
            // The variable list under the caret closes by itself.
            if (!nested && !document.querySelector("[data-typeahead-menu]")) return
            event.preventDefault()
            nested?.dispatchEvent(new Event("cancel", { cancelable: true }))
          }}>
          <header className="event-wizard__head">
            <div className="flex items-center justify-between gap-3">
              <DialogPrimitive.Title className="ib-modal__title">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Close className="ib-icon-btn ib-modal__close" aria-label={t("common.close")} disabled={busy}><X aria-hidden="true" /></DialogPrimitive.Close>
            </div>
            {nav}
          </header>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}

export function WizardButton({ variant, submit, busy, busyLabel, disabled, onClick, children }: { variant?: "outline"; submit?: boolean; busy?: boolean; busyLabel?: string; disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  return <EventButton className={variant ? "ib-btn" : "ib-btn ib-btn--primary"} type={submit ? "submit" : "button"} busy={!!busy} busyLabel={busyLabel ?? ""} disabled={disabled} onClick={onClick}>{children}</EventButton>
}
