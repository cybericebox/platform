import type { ReactNode } from "react"
import { FieldHelp } from "./field-help"

/** The label of a field, as the panel draws it: the name, the star of a required one and what it is for behind "?". */
export function FieldLabel({ htmlFor, required, help, children }: { htmlFor?: string; required?: boolean; help?: string; children: ReactNode }) {
  return <span className="mb-1 flex items-center gap-1 text-sm font-medium text-(--ib-body)">
    {htmlFor ? <label htmlFor={htmlFor}>{children}</label> : <span>{children}</span>}
    {required && <span aria-hidden="true" className="-ml-0.5 text-(--ib-danger)">*</span>}
    {help && <FieldHelp title={typeof children === "string" ? children : ""} text={help} />}
  </span>
}
