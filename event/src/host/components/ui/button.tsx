"use client"

import type { Ref } from "react"
import { cn } from "@/utils/cn"
import { Button as SharedButton, type ButtonProps } from "@ui/button/button"

/** The shared button as an event site's shared components use it: a button submits only when it says so. */
export function Button({ type, asChild, ...props }: ButtonProps & { ref?: Ref<HTMLButtonElement> }) {
  // An icon button is the event's own square: only the text button is shared so far.
  if (props.size === "icon" && !asChild && !props.busy) {
    const rest: Record<string, unknown> = { ...props }
    for (const key of ["size", "variant", "busy", "busyLabel"]) delete rest[key]
    return <button {...rest} type={type ?? "button"} className={cn("ib-icon-btn", props.className)} />
  }
  return <SharedButton {...props} asChild={asChild} type={asChild ? type : type ?? "button"} />
}

export { buttonVariants, type ButtonProps } from "@ui/button/button"
/** Turns the event's own icon button red on hover and focus. */
export const dangerIconClass = "ib-btn--danger-icon"
export {EventButton} from "@/components/ui/EventButton"
