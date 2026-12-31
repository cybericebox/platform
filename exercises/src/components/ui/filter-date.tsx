"use client"

import { DateTimePicker } from "@ui/controls/date-time-picker"
import { shortDay } from "@ui/table/shortDate"

/** The date field of a table filter: our date picker, a day as YYYY-MM-DD. */
export function FilterDate({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <DateTimePicker dateOnly value={value} onChange={onChange} aria-label={label} />
}

/** How a chosen day reads on the filter itself. */
export const filterDateText = (day: string) => shortDay(`${day}T00:00`)
