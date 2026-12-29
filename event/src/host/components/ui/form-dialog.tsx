"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { DialogModal } from "@/components/event/DialogModal"

/** A dialog with a form on the event site's native dialog. It does not close while busy. */
export function FormDialog({ title, description, busy = false, onClose, footer, children }: { title: string; description?: ReactNode; busy?: boolean; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  // The dialog starts in its first field, as the panel's does: a native dialog would focus the close button.
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.querySelector<HTMLElement>("textarea, input")?.focus() }, [])
  return <DialogModal open title={title} description={description} size="md" closable={!busy} onClose={onClose} footer={footer}><div ref={body} className="contents">{children}</div></DialogModal>
}
