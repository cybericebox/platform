import type { ReactNode } from "react"
import { FieldHelp } from "@/components/ui/field-help"

/** The label of a field: its name, the star of a required one, and what it is for behind "?". */
export function FieldLabel({ htmlFor, required, help, inRow, children }: { htmlFor?: string; required?: boolean; help?: string; inRow?: boolean; children: ReactNode }) {
  // Over its field the label stands 4px away, in every form; beside a switch (inRow) there is no gap. The row is as high
  // as its line of text: "?" takes no height of its own (tooltip.css .ib-help), so fields side by side line up.
  return <span className={`flex items-center gap-1 text-sm font-medium text-foreground${inRow ? "" : " mb-1"}`}>
    {htmlFor ? <label htmlFor={htmlFor}>{children}</label> : <span>{children}</span>}
    {required && <span aria-hidden="true" className="-ml-0.5 text-destructive">*</span>}
    {help && <FieldHelp text={help} />}
  </span>
}
