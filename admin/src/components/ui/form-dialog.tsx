"use client"

import type { ReactNode } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/** A dialog with a form: its title, one line about it, the fields and the buttons. It does not close while busy. */
export function FormDialog({ title, description, busy = false, onClose, footer, children }: { title: string; description?: ReactNode; busy?: boolean; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle>{description && <DialogDescription>{description}</DialogDescription>}</DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
