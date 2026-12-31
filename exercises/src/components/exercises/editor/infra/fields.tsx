"use client"

import type { ChangeEvent } from "react"
import { NumberField } from "@ui/controls/number-field"
import type { ReactNode } from "react"
import { Controller, useFormContext, type FieldPath } from "react-hook-form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@ui/controls/textarea"
import { SelectMenu, type SelectMenuOption } from "@ui/controls/select-menu"
import { FieldLabel } from "@/components/ui/field-label"
import type { HelpContent } from "@/components/ui/help-content"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { cn } from "@/utils/cn"
import { FieldError, fieldProps, useFieldError } from "../fieldErrors"

export type FormPath = string
const asPath = (path: FormPath) => path as FieldPath<DraftFormValues>

/** `Variants.0.Topology` of a variant. */
export const topologyPath = (variantIndex: number) => `Variants.${variantIndex}.Topology`
/** `Variants.0.Topology.Devices.2` of a device. */
export const devicePath = (variantIndex: number, deviceIndex: number) => `${topologyPath(variantIndex)}.Devices.${deviceIndex}`

type LabelProps = { label: string; required?: boolean; help?: HelpContent; helpText?: string }

/** A text control bound to a form path: label (asterisk, «?»), the control, and its error beside it. */
export function InputField({ name, label, required, help, helpText, placeholder, disabled, mono, number = false, className, maxLength, inputMode, onValue, autoComplete = "off" }: LabelProps & {
  name: FormPath
  placeholder?: string
  disabled?: boolean
  mono?: boolean
  /** A number: the shared number field. */
  number?: boolean
  className?: string
  maxLength?: number
  inputMode?: "numeric" | "text"
  /** Called with every typed value, after the form took it. */
  onValue?: (value: string) => void
  autoComplete?: string
}) {
  const { control } = useFormContext<DraftFormValues>()
  const error = useFieldError(name)
  const props = fieldProps(name, error)
  return <div className={cn("min-w-0", className)}>
    <FieldLabel text={label} required={required} htmlFor={props.id} help={help} helpText={helpText} className="mb-1" />
    <Controller control={control} name={asPath(name)} render={({ field }) => {
      const shared = { ...props, ref: field.ref, name: field.name, value: String(field.value ?? ""), disabled, placeholder, maxLength, className: cn(mono && "font-mono text-[13px]"),
        onBlur: field.onBlur, onChange: (event: ChangeEvent<HTMLInputElement>) => { field.onChange(event.target.value); onValue?.(event.target.value) } }
      return number ? <NumberField {...shared} /> : <Input {...shared} inputMode={inputMode} type="text" autoComplete={autoComplete} spellCheck={false} />
    }} />
    <FieldError path={name} />
  </div>
}

/** A dropdown bound to a form path (one of many: the filled dot, in the reserved left column). */
export function SelectField({ name, label, required, help, helpText, options, disabled, className, menuClassName, onValue, placeholder, emptyAs }: LabelProps & {
  name: FormPath
  options: SelectMenuOption[]
  disabled?: boolean
  className?: string
  menuClassName?: string
  onValue?: (value: string) => void
  placeholder?: string
  /** The option shown while the stored value is empty (the stored default). */
  emptyAs?: string
}) {
  const { control } = useFormContext<DraftFormValues>()
  const error = useFieldError(name)
  const props = fieldProps(name, error)
  return <div className={cn("min-w-0", className)}>
    <FieldLabel text={label} required={required} htmlFor={props.id} help={help} helpText={helpText} className="mb-1" />
    <Controller control={control} name={asPath(name)} render={({ field }) => <SelectMenu {...props} ariaLabel={label} value={String(field.value || emptyAs || "")} options={options} disabled={disabled} placeholder={placeholder}
      className="w-full" menuClassName={menuClassName} onChange={(value) => { field.onChange(value); onValue?.(value) }} />} />
    <FieldError path={name} />
  </div>
}

/** A multi-line code text bound to a form path. */
export function TextAreaField({ name, label, required, help, helpText, placeholder, disabled, rows = 5, className }: LabelProps & {
  name: FormPath
  placeholder?: string
  disabled?: boolean
  rows?: number
  className?: string
}) {
  const { control } = useFormContext<DraftFormValues>()
  const error = useFieldError(name)
  const props = fieldProps(name, error)
  return <div className={cn("min-w-0", className)}>
    <FieldLabel text={label} required={required} htmlFor={props.id} help={help} helpText={helpText} className="mb-1" />
    <Controller control={control} name={asPath(name)} render={({ field }) => <Textarea {...props} ref={field.ref} name={field.name} value={String(field.value ?? "")} rows={rows} disabled={disabled} placeholder={placeholder} wrap="off" spellCheck={false}
      className="font-mono text-[13px]" onBlur={field.onBlur} onChange={(event) => field.onChange(event.target.value)} />} />
    <FieldError path={name} />
  </div>
}

/**
 * A titled block of a dialog section: the heading (with a count and an action on the right), an optional one-line description
 * under it, and its body. A section header never has a «?» (help icons stand only beside the labels of input fields).
 */
export function Block({ title, count, actions, children, id, description }: { title: string; count?: number | string; actions?: ReactNode; children: ReactNode; id?: string; description?: string }) {
  const descriptionId = id && description ? `${id}-description` : undefined
  return <section id={id} aria-label={title} aria-describedby={descriptionId} className="min-w-0 space-y-2">
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", actions && "min-h-8")}>
      <h4 className="flex min-h-0 items-center text-sm font-semibold text-foreground">
        {title}{count !== undefined && count !== 0 && count !== "" && <span className="ml-1.5 text-sm font-normal text-muted-foreground">· {count}</span>}
      </h4>
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {description && <p id={descriptionId} className="text-xs text-muted-foreground">{description}</p>}
    {children}
  </section>
}

/** A grid of fields of standard widths: one column on a phone, two from a wide dialog. */
export function FieldGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid min-w-0 grid-cols-1 gap-x-5 gap-y-4 @md:grid-cols-2", className)}>{children}</div>
}
