// A date in a table, the same on every site: «26.12, 18:40», with the year only when it is another year. Never cut.
const two = (value: number) => String(value).padStart(2, "0")

export function shortDay(value: string | number | Date, now = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  const year = date.getFullYear() === now.getFullYear() ? "" : `.${two(date.getFullYear() % 100)}`
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}${year}`
}

export function shortDateTime(value: string | number | Date, { seconds = false, now = new Date() } = {}): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return `${shortDay(date, now)}, ${two(date.getHours())}:${two(date.getMinutes())}${seconds ? `:${two(date.getSeconds())}` : ""}`
}
