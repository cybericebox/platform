"use client"

import { useT } from "@/i18n/useT"
import * as React from "react"

import { Input, type InputProps } from "@/components/ui/input"
import { cn } from "@/utils/cn"

type PasswordInputProps = Omit<InputProps, "type"> & {
  // Controlled reveal state, so a password + confirmation pair shows / hides together.
  shown?: boolean
  onShownChange?: (shown: boolean) => void
  // A write-only secret is never shown back, so it has no "Show" button.
  writeOnly?: boolean
}

// ds-v2 .ib-input-wrap--password: input + "Show" / "Hide" text button (as in id-frontend).
const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, shown: shownProp, onShownChange, writeOnly = false, ...props }, ref) => {
    const t = useT()
    const [shownState, setShownState] = React.useState(false)
    const shown = shownProp ?? shownState
    const toggle = () => {
      setShownState(!shown)
      onShownChange?.(!shown)
    }
    return (
      <div className="relative w-full">
        <Input
          ref={ref}
          type={shown ? "text" : "password"}
          className={cn(!writeOnly && "pr-24", className)}
          {...props}
        />
        {!props.disabled && !writeOnly && (
          <button
            type="button"
            onClick={toggle}
            aria-pressed={shown}
            data-in-field
            className="absolute inset-y-1 right-1 inline-flex items-center rounded-sm px-2.5 text-xs font-medium text-[var(--ib-dim)] hover:bg-[var(--ib-hover)] hover:text-[var(--ib-ink)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--ib-action)]"
          >
            {shown ? t("admin.password.hide") : t("admin.password.show")}
          </button>
        )}
      </div>
    )
  }
)
PasswordInput.displayName = "PasswordInput"

export { PasswordInput }
