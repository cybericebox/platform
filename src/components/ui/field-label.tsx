import type { ReactNode } from "react"
import { FieldHelp } from "@/components/ui/field-help"

/** The label of a field: its name, the star of a required one, and what it is for behind "?". */
export function FieldLabel({ htmlFor, required, help, children }: { htmlFor?: string; required?: boolean; help?: string; children: ReactNode }) {
  return <span className="flex min-h-6 items-center gap-1 text-sm font-medium text-foreground">
    {htmlFor ? <label htmlFor={htmlFor}>{children}</label> : <span>{children}</span>}
    {required && <span aria-hidden="true" className="text-destructive">*</span>}
    {help && <FieldHelp text={help} />}
  </span>
}
