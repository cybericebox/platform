import type { InputHTMLAttributes, Ref } from "react"
import { cn } from "@/utils/cn"

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input {...props} className={cn("event-manage-input", className)} />
}
