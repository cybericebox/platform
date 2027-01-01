"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"

import { cn } from "@host/utils/cn"
import { escapeIsOwned } from "./own-escape"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-(--ib-z-dialog,50) bg-[var(--ib-backdrop)] ib-overlay-in",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

/** Mounted with the open content, before focus moves into it: notes the element that had focus. */
function RememberOpener({ onNote }: { onNote: (element: HTMLElement | null) => void }) {
  React.useLayoutEffect(() => {
    const active = document.activeElement
    // Opened from a menu: the item is gone with the menu, so focus goes back to the button that opened it.
    const labelled = active?.closest('[role="menu"]')?.getAttribute("aria-labelledby")
    const trigger = labelled ? document.getElementById(labelled) : null
    onNote(trigger ?? (active instanceof HTMLElement && active !== document.body ? active : null))
  }, [onNote])
  return null
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { onOverlayPointerDown?: React.PointerEventHandler<HTMLDivElement> }
>(({ className, children, onOverlayPointerDown, onCloseAutoFocus, onEscapeKeyDown, ...props }, ref) => {
  // A dialog opened from state (not through DialogTrigger) has no trigger for Radix to return focus to:
  // remember the element that had focus when the content mounted and give focus back to it on close.
  const opener = React.useRef<HTMLElement | null>(null)
  const note = React.useCallback((element: HTMLElement | null) => { opener.current = element }, [])
  return <DialogPortal>
    <DialogOverlay onPointerDown={onOverlayPointerDown} />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "ib-sdialog fixed left-[50%] top-[50%] z-(--ib-z-dialog,50) grid grid-cols-[minmax(0,1fr)] min-w-0 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto overscroll-contain border bg-card p-6 ib-dialog-in sm:rounded-lg",
        className
      )}
      onCloseAutoFocus={(event) => {
        onCloseAutoFocus?.(event)
        if (event.defaultPrevented) return
        const target = opener.current
        if (target?.isConnected) { event.preventDefault(); target.focus() }
      }}
      onEscapeKeyDown={(event) => {
        onEscapeKeyDown?.(event)
        if (escapeIsOwned(event)) event.preventDefault()
      }}
      {...props}
    >
      <RememberOpener onNote={note} />
      {children}
    </DialogPrimitive.Content>
  </DialogPortal>
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-snug tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
