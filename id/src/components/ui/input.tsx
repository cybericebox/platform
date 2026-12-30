import * as React from "react"

import { cn } from "@/utils/cn"
import { useKeepTyped } from "@ui/security/useKeepTyped"

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    const own = React.useRef<HTMLInputElement>(null)
    React.useImperativeHandle(ref, () => own.current!, [])
    useKeepTyped(own, props.id, props.onChange)
    return (
      <input
        type={type}
        className={cn(
          // ds-v2 .ib-input
          "flex h-8 pointer-coarse:h-11 w-full rounded-(--ib-control-r) border border-control bg-surface px-3 text-[length:var(--ib-control-fs)] pointer-coarse:text-field text-ink caret-action transition-colors placeholder:text-placeholder hover:border-dim file:border-0 file:bg-transparent file:text-sm file:font-medium focus:outline-2 focus:-outline-offset-1 focus:outline-action focus:border-action aria-invalid:border-danger aria-invalid:focus:outline-danger disabled:cursor-not-allowed disabled:border-line disabled:text-faint read-only:border-line read-only:bg-paper read-only:text-dim",
          className
        )}
        ref={own}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
