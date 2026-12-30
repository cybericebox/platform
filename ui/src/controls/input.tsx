import * as React from "react"

import { cn } from "@host/utils/cn"
import { CONTROL_SHAPE } from "./control"

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          `flex w-full ${CONTROL_SHAPE} px-3 py-2 text-foreground transition-colors placeholder:text-placeholder file:border-0 file:bg-transparent file:text-[length:var(--ib-control-fs)] file:font-medium focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-65`,
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
