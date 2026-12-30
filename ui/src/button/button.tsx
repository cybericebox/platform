"use client"

import * as React from "react"
import { Slot } from "@radix-ui/react-slot"

import { cn } from "@host/utils/cn"
import { BusyMark } from "@host/components/ui/busy-mark"
import { BusyFaces } from "./busy-faces"
import { useHydrated } from "@ui/security/useHydrated"

// btn-on-fill: on a filled button the busy crest is lightened.
const VARIANTS = {
  default: "ib-btn--primary btn-on-fill",
  destructive: "ib-btn--danger-solid btn-on-fill",
  danger: "ib-btn--danger",
  outline: "",
  secondary: "",
  ghost: "ib-btn--ghost",
  "danger-ghost": "ib-btn--ghost ib-btn--danger-icon",
  link: "ib-btn--link",
} as const

export type ButtonLook = { variant?: keyof typeof VARIANTS | null; size?: "default" | "icon" | null; className?: string }

/** The classes of the button, for a control that only looks like one (a file field's label). */
export function buttonVariants({ variant, size, className }: ButtonLook = {}): string {
  return cn("ib-btn", VARIANTS[variant ?? "default"], size === "icon" && "ib-btn--icon", className)
}

/** Turns an icon button that deletes or removes red on hover and on keyboard focus. */
export const dangerIconClass = "ib-btn--danger-icon"

// A button that can be busy must say what it is doing: `busyLabel` is required whenever `busy` is passed.
type BusyProps = { busy?: false; busyLabel?: string } | { busy: boolean; busyLabel: string }

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & Omit<ButtonLook, "className"> & BusyProps & { asChild?: boolean }

/** The one button of every site: one height (32 px, 44 px on touch), disabled and naming the operation while busy. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, busy = false, busyLabel, disabled, type, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    // The submit button of a page not yet ready does not send its form; it looks as it will.
    const preparing = !useHydrated() && type === "submit"
    return (
      <Comp
        className={buttonVariants({ variant, size, className: cn("admin-tap disabled:pointer-events-none", className) })}
        ref={ref}
        type={asChild ? type : type ?? "button"}
        disabled={disabled || busy || preparing}
        data-preparing={preparing && !disabled && !busy ? "" : undefined}
        aria-busy={busy || undefined}
        {...props}
      >
        {asChild || busyLabel === undefined ? children
          // An icon button has no room for words: the mark takes the icon's place.
          : size === "icon" ? (busy ? <><BusyMark /><span className="sr-only">{busyLabel}</span></> : children)
            : <BusyFaces busy={busy} label={busyLabel} mark={<BusyMark idle={!busy} />}>{children}</BusyFaces>}
      </Comp>
    )
  }
)
Button.displayName = "Button"
