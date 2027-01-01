// The title of a calendar: a Ukrainian month name with the year suffix has a capital first letter only (CSS capitalize made
// the capital of the year suffix too).
export function monthTitle(month: Date, locale: string): string {
  const text = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month)
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}
