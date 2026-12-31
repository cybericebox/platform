"use client"

import { useT } from "@host/i18n/useT"
import { t } from "@host/i18n/t"
import { getLocale } from "@host/lib/language"
import * as React from "react"
import * as Popover from "@radix-ui/react-popover"
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@host/components/ui/button"
import { HoverTooltip } from "@host/components/ui/hover-tooltip"
import { currentZone, zoneCity, zoneOffset } from "../time/zone"

// Same picker as event-frontend's EventDateTimePicker (copied, not imported):
// a calendar popover with keyboard grid navigation and a time row that works
// before a day is picked. Values are wall-clock "YYYY-MM-DDTHH:mm" strings in
// the viewer's own time zone (shown next to the value).

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> & {
  /** What an empty field says instead of “pick a date”. */
  placeholder?: string
  value: string
  onChange: (value: string) => void
  allowClear?: boolean
  /** The latest moment that can be chosen: later days are disabled and later times are clamped to it. */
  max?: Date
  /** Display the offset of a retained instant, without changing wall-clock selection semantics. */
  displayInstant?: string
  /** A date alone: the value is "YYYY-MM-DD", there is no time row and a chosen day closes the calendar. */
  dateOnly?: boolean
  /** The earliest day that can be chosen. */
  min?: Date
  /** Opt-in form-local localization and full, wrapping value with an accessible description. */
  locale?: string
  wrapValue?: boolean
  describeValue?: boolean
}

type Part = "hour" | "minute"
const PART_MAX: Record<Part, number> = { hour: 23, minute: 59 }
const WEEKDAY_KEYS = ["ui.weekday.mon", "ui.weekday.tue", "ui.weekday.wed", "ui.weekday.thu", "ui.weekday.fri", "ui.weekday.sat", "ui.weekday.sun"]
const pad = (value: number) => String(value).padStart(2, "0")
const datePart = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const monthStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1)
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

function selectedDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(value)) return null
  // A date alone is a day of the viewer's clock, not a UTC midnight.
  const date = new Date(value.includes("T") ? value : `${value}T00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function dateLabel(date: Date, locale: string = getLocale()): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(date).replace(/\s*р\.$/, "")
}

// Same day in another month, clamped to that month's last day.
function addMonths(date: Date, months: number): Date {
  const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate()
  return new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), last))
}

function moveDay(date: Date, key: string, shift: boolean): Date | null {
  switch (key) {
    case "ArrowLeft": return addDays(date, -1)
    case "ArrowRight": return addDays(date, 1)
    case "ArrowUp": return addDays(date, -7)
    case "ArrowDown": return addDays(date, 7)
    case "Home": return addDays(date, -((date.getDay() + 6) % 7))
    case "End": return addDays(date, 6 - (date.getDay() + 6) % 7)
    case "PageUp": return addMonths(date, shift ? -12 : -1)
    case "PageDown": return addMonths(date, shift ? 12 : 1)
    default: return null
  }
}

function timePart(raw: string, max: number): number | null {
  if (!/^\d{1,2}$/.test(raw.trim())) return null
  const value = Number(raw)
  return value <= max ? value : null
}

// The zone in our words: the translated city of Kyiv, the offset on that date.
export function zoneLabel(at: Date = new Date(), zoneID: string = currentZone()): { zone: string; offset: string } {
  return { zone: zoneCity(zoneID) ?? t("ui.dateTime.zoneKyiv"), offset: zoneOffset(at, zoneID) }
}

// a Ukrainian month name with the year suffix, lower case → the same with a capital first letter: only the first letter of the line is a capital (CSS capitalize made the capital of the year suffix).
export function monthTitle(month: Date, locale: string = getLocale()): string {
  const text = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month)
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}

export const DateTimePicker = React.forwardRef<HTMLButtonElement, Props>(function DateTimePicker({ value, onChange, allowClear, max, min, dateOnly, displayInstant, locale = getLocale(), wrapValue, describeValue, placeholder, onBlur, disabled, id, name, "aria-label": ariaLabel, "aria-describedby": describedBy, "aria-invalid": invalid, ...rest }, ref) {
  const t = useT()
  const chosen = selectedDate(value)
  const [open, setOpen] = React.useState(false)
  const [focused, setFocused] = React.useState<Date>(() => chosen ?? new Date())
  const [month, setMonth] = React.useState<Date>(() => monthStart(chosen ?? new Date()))
  const [drafts, setDrafts] = React.useState<Record<Part, string> | null>(null)
  const gridRef = React.useRef<HTMLDivElement>(null)
  const moved = React.useRef(false)
  const calendarId = React.useId()
  const retained = displayInstant ? new Date(displayInstant) : null
  const { zone, offset } = zoneLabel(retained && Number.isFinite(retained.getTime()) ? retained : chosen ?? undefined)
  const valueId = `${calendarId}-value`
  const zoneId = `${calendarId}-zone`
  const time = { hour: chosen?.getHours() ?? 9, minute: chosen?.getMinutes() ?? 0 }
  const shown = drafts ?? { hour: pad(time.hour), minute: pad(time.minute) }
  const offsetDays = (monthStart(month).getDay() + 6) % 7
  const days = Array.from({ length: 42 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - offsetDays + 1))
  const [today] = React.useState(() => datePart(new Date()))

  React.useEffect(() => {
    if (!open || !moved.current) return
    moved.current = false
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${datePart(focused)}"]`)?.focus()
  }, [focused, open])

  function openChange(next: boolean) {
    if (next) {
      const start = chosen ?? new Date()
      setFocused(start)
      setMonth(monthStart(start))
      setDrafts(null)
    }
    setOpen(next)
  }

  const afterMax = (day: Date) => !!max && day.getTime() > max.getTime()
  const beforeMin = (day: Date) => !!min && day.getTime() < new Date(min.getFullYear(), min.getMonth(), min.getDate()).getTime()

  function emit(day: Date, parts: { hour: number; minute: number }) {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), parts.hour, parts.minute)
    const limit = max && afterMax(at) ? new Date(max.getFullYear(), max.getMonth(), max.getDate(), max.getHours(), max.getMinutes()) : at
    onChange(`${datePart(limit)}T${pad(limit.getHours())}:${pad(limit.getMinutes())}`)
  }

  function pick(day: Date) {
    setFocused(day)
    if (day.getMonth() !== month.getMonth()) setMonth(monthStart(day))
    if (!dateOnly) { emit(day, time); return }
    onChange(datePart(day))
    setOpen(false)
  }

  function dayKey(event: React.KeyboardEvent<HTMLButtonElement>, day: Date) {
    const next = moveDay(day, event.key, event.shiftKey)
    if (!next) return
    event.preventDefault()
    if (afterMax(next) || beforeMin(next)) return
    moved.current = true
    setFocused(next)
    if (next.getMonth() !== month.getMonth() || next.getFullYear() !== month.getFullYear()) setMonth(monthStart(next))
  }

  function changeMonth(delta: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + delta, 1)
    setMonth(next)
    setFocused(new Date(next.getFullYear(), next.getMonth(), Math.min(focused.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate())))
  }

  // Time works before a day is chosen too: it then applies to today.
  function commitPart(part: Part, raw: string) {
    if (drafts === null) return
    const parsed = timePart(raw, PART_MAX[part])
    setDrafts(null)
    if (parsed !== null) emit(chosen ?? new Date(), { ...time, [part]: parsed })
  }

  function typePart(part: Part, raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 2)
    setDrafts({ ...shown, [part]: digits })
    if (digits.length === 2 && timePart(digits, PART_MAX[part]) !== null) emit(chosen ?? new Date(), { ...time, [part]: Number(digits) })
  }

  function partKey(event: React.KeyboardEvent<HTMLInputElement>, part: Part) {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()
      setDrafts(null)
      const max = PART_MAX[part]
      emit(chosen ?? new Date(), { ...time, [part]: (time[part] + (event.key === "ArrowUp" ? 1 : -1) + max + 1) % (max + 1) })
    } else if (event.key === "Enter") {
      event.preventDefault()
      commitPart(part, event.currentTarget.value)
    }
  }

  return <Popover.Root open={open} onOpenChange={openChange}>
    <Popover.Trigger {...rest} ref={ref} id={id} name={name} type="button" aria-label={ariaLabel} aria-describedby={[describedBy, describeValue ? valueId : "", chosen && !dateOnly ? zoneId : ""].filter(Boolean).join(" ") || undefined} aria-haspopup="dialog" data-invalid={invalid} aria-invalid={invalid} disabled={disabled} onBlur={onBlur} className={`${wrapValue ? "h-auto min-h-8 py-2 leading-5 [&>span:first-child]:whitespace-normal [&>span:first-child]:break-words" : "h-8 pointer-coarse:h-11"} flex w-full items-center gap-2 rounded-(--ib-control-r) border border-border bg-card px-3 text-left text-[length:var(--ib-control-fs)] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-65`}>
      {/* The zone takes a second, unseen line when the field is too narrow for it: the date is never cut for it. */}
      <span className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-2 ${wrapValue ? "" : "h-5 overflow-hidden leading-5"}`}>
        <span id={valueId} className={`min-w-0 max-w-full flex-auto ${wrapValue ? "" : "truncate"} tabular-nums ${chosen ? "" : "text-placeholder"}`}>{chosen ? dateOnly ? dateLabel(chosen, locale) : t("ui.dateTime.value", { date: dateLabel(chosen, locale), time: `${pad(time.hour)}:${pad(time.minute)}` }) : placeholder ?? t(dateOnly ? "ui.dateTime.datePlaceholder" : "ui.dateTime.placeholder")}</span>
        {chosen && !dateOnly && <HoverTooltip text={t("ui.dateTime.zone", { zone, offset })} className="shrink-0"><span id={zoneId} className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{offset}{describeValue && <span className="sr-only"> {zone}</span>}</span></HoverTooltip>}
      </span>
      <CalendarDays aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="start" sideOffset={8} collisionPadding={8} aria-label={ariaLabel} className="z-(--ib-z-popover,80) grid max-h-[var(--radix-popover-content-available-height)] w-[min(21rem,calc(100vw-1rem))] gap-2 overflow-y-auto rounded-(--ib-popup-r) border border-border bg-popover p-3 text-popover-foreground outline-none"
        onOpenAutoFocus={(event) => { event.preventDefault(); gridRef.current?.querySelector<HTMLButtonElement>("[tabindex='0']")?.focus() }}>
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="icon" aria-label={t("ui.dateTime.prevMonth")} onClick={() => changeMonth(-1)}><ChevronLeft aria-hidden="true" className="h-4 w-4" /></Button>
          <strong id={`${calendarId}-month`} aria-live="polite" className="text-sm font-semibold">{monthTitle(month, locale)}</strong>
          <Button type="button" variant="ghost" size="icon" aria-label={t("ui.dateTime.nextMonth")} onClick={() => changeMonth(1)} disabled={afterMax(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
        </div>
        <div aria-hidden="true" className="grid grid-cols-7 gap-0.5 text-center text-xs text-muted-foreground">{WEEKDAY_KEYS.map((key) => <span key={key} className="py-1">{t(key)}</span>)}</div>
        <div ref={gridRef} role="group" aria-labelledby={`${calendarId}-month`} className="grid grid-cols-7 gap-0.5">{days.map((day) => {
          const key = datePart(day)
          const isSelected = !!chosen && key === datePart(chosen)
          return <button key={key} data-day={key} type="button" tabIndex={key === datePart(focused) ? 0 : -1} aria-label={dateLabel(day, locale)} aria-pressed={isSelected} aria-current={key === today ? "date" : undefined}
            disabled={afterMax(day) || beforeMin(day)} onClick={() => pick(day)} onKeyDown={(event) => dayKey(event, day)}
            className={`h-8 rounded-md text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-primary ${key === today ? "font-semibold underline underline-offset-[3px]" : ""} ${isSelected ? "bg-primary text-primary-foreground" : day.getMonth() === month.getMonth() ? "text-foreground hover:bg-accent" : "text-muted-foreground hover:bg-accent"} disabled:opacity-30 disabled:hover:bg-transparent`}>{day.getDate()}</button>
        })}</div>
        {!dateOnly && <div className="grid gap-3 border-t border-border pt-3">
          <div role="group" aria-label={t("ui.dateTime.time")} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{t("ui.dateTime.time")}</span>
            {(["hour", "minute"] as const).map((part, index) => <span key={part} className="inline-flex items-center gap-1">
              {index > 0 && <span aria-hidden="true">:</span>}
              <input aria-label={t(`ui.dateTime.${part}`)} inputMode="numeric" autoComplete="off" maxLength={2} value={shown[part]}
                onFocus={(event) => event.currentTarget.select()} onChange={(event) => typePart(part, event.target.value)}
                onBlur={(event) => commitPart(part, event.currentTarget.value)} onKeyDown={(event) => partKey(event, part)}
                className="h-8 pointer-coarse:h-11 w-10 rounded-(--ib-control-r) border border-border bg-card text-center tabular-nums focus-visible:outline-2 focus-visible:outline-primary" />
            </span>)}
            <span className="ml-auto text-xs text-muted-foreground">{t("ui.dateTime.zone", { zone, offset })}</span>
          </div>
          <div className="flex items-center justify-end gap-2">
            {allowClear && chosen && <Button type="button" variant="ghost" className="text-muted-foreground" onClick={() => { onChange(""); setOpen(false) }}>{t("ui.dateTime.clear")}</Button>}
            <Popover.Close asChild><Button type="button">{t("ui.dateTime.done")}</Button></Popover.Close>
          </div>
        </div>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
})
