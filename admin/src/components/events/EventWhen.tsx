import { shortDateTime, shortDay } from "@ui/table/shortDate"
import { isUnsetEventDate } from "@/lib/eventDates"

type T = (key: string, vars?: Record<string, string>) => string
type Dates = { StartAt?: string | null; FinishAt?: string | null }

const known = (value: string | null | undefined) => (value && !isUnsetEventDate(value) ? value : null)

/** When an event runs, as one or two pieces that never break inside: «28.12, 10:00 –» «31.12, 18:00». */
export function whenParts(t: T, { StartAt, FinishAt }: Dates): string[] {
  const start = known(StartAt)
  const finish = known(FinishAt)
  if (!start) return [finish ? t("admin.events.when.until", { date: shortDateTime(finish) }) : "—"]
  if (!finish) return [t("admin.events.when.from", { date: shortDateTime(start) })]
  // A finish on the day of the start says its time only.
  const day = shortDay(start)
  const end = shortDateTime(finish)
  return [`${shortDateTime(start)} –`, new Date(start).toDateString() === new Date(finish).toDateString() ? end.slice(day.length + 2) : end]
}

export const whenText = (t: T, dates: Dates) => whenParts(t, dates).join(" ")

/** The dates of a table cell: the second one goes to its own line when the column is narrow, nothing is cut. */
export function EventWhen({ t, ...dates }: Dates & { t: T }) {
  return <span className="inline-flex flex-wrap gap-x-1 whitespace-normal leading-4 tabular-nums">
    {whenParts(t, dates).map((part) => <span key={part} className="whitespace-nowrap">{part}</span>)}
  </span>
}
