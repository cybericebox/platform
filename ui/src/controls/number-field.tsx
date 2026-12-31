"use client"

import * as React from "react"
import { Input } from "./input"

export type NumberFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode"> & {
  /** Allow a fractional part. */
  decimal?: boolean
  /** The typed text, "" while empty; a sign or a second separator never reaches it. Read it with parseNumberInput. */
  onValue?: (value: string) => void
}

const INTEGER = /^\d*$/
const DECIMAL = /^\d*\.?\d*$/

/** The browser's number field with what every one of ours needs: the wheel scrolls the page and never changes the number. */
function numberProps({ decimal = false, onValue, onChange, onWheel, step, className, ...props }: NumberFieldProps) {
  return {
    ...props,
    type: "number",
    inputMode: decimal ? "decimal" as const : "numeric" as const,
    step: step ?? (decimal ? "any" : 1),
    autoComplete: "off",
    className: className ? `ib-number ${className}` : "ib-number",
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      onChange?.(event)
      if (onValue && (decimal ? DECIMAL : INTEGER).test(event.target.value)) onValue(event.target.value)
    },
    onWheel: (event: React.WheelEvent<HTMLInputElement>) => {
      onWheel?.(event)
      if (event.currentTarget === document.activeElement) event.currentTarget.blur()
    },
  }
}

/** Every number typed on a site of ours, in the frame and height of its text fields. */
export const NumberField = React.forwardRef<HTMLInputElement, NumberFieldProps>((props, ref) => <Input {...numberProps(props)} ref={ref} />)
NumberField.displayName = "NumberField"

/** The same field where a site draws its own frame by class (the event site). */
export const PlainNumberField = React.forwardRef<HTMLInputElement, NumberFieldProps>((props, ref) => <input {...numberProps(props)} ref={ref} />)
PlainNumberField.displayName = "PlainNumberField"

/** "" → null (not set); a positive number → the number; anything else → NaN. */
export function parseNumberInput(value: string, integer = false): number | null {
  const text = value.trim()
  if (text === "") return null
  const number = Number(text)
  if (!Number.isFinite(number) || number <= 0 || (integer && !Number.isInteger(number))) return Number.NaN
  return number
}
