"use client"

import { Input } from "./input"

/** The date field of a table filter on an event site: the plain one it has always had. */
export function FilterDate({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <Input type="date" value={value} aria-label={label} onChange={(event) => onChange(event.target.value)} />
}

/** How a chosen day reads on the filter itself. */
export const filterDateText = (day: string) => day
