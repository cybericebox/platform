"use client"

import { useId, type FormHTMLAttributes, type ReactNode } from "react"
import { CircleHelp } from "lucide-react"
import { HoverTooltip } from "../controls/hover-tooltip"

// The form page of the page standard (5b, 16.13): white cards over the whole width; a card's name at its top left,
// its own buttons at the right of it, the fields right under it over the whole card. The page's «Зберегти» stands in the page head and names the form (form={id}).
export function FormPage({ children, className, ...form }: FormHTMLAttributes<HTMLFormElement>) {
  return <form method="post" noValidate className={className ? `ib-form-page ${className}` : "ib-form-page"} {...form}>{children}</form>
}

export function FormCard({ title, help, helpContent, actions, children }: { title: ReactNode; /** One short sentence, behind «?». */ help?: string; /** The same text laid out; `help` stays its name. */ helpContent?: ReactNode; /** What acts on the whole section, at the right of its name. */ actions?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className="ib-form-card" aria-labelledby={id}>
      <header className="ib-form-card__head">
        <h2 id={id} className="ib-form-card__title">{title}</h2>
        {help && <HoverTooltip text={help} content={helpContent} describe tap><button type="button" className="ib-form-card__help" aria-label={help}><CircleHelp size={16} aria-hidden="true" /></button></HoverTooltip>}
        {actions && <div className="ib-form-card__actions">{actions}</div>}
      </header>
      <div className="ib-form-card__fields">{children}</div>
    </section>
  )
}

/** Short fields that belong together stand in one row («Від» · «До»). */
export function FormRow({ children }: { children: ReactNode }) {
  return <div className="ib-form-row">{children}</div>
}
