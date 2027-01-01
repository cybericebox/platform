import { unglue } from "@ui/i18n/shortWords"

// A CSV of what a table shows. A cell that a spreadsheet would run as a formula is kept as text.
function cell(shown: string): string {
  // The no-break spaces of the interface are for lines on a screen: in a file they only hide a text from a search.
  const value = unglue(shown)
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(cell).join(",")).join("\r\n")
}

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** The byte order mark lets a spreadsheet read Ukrainian text as UTF-8. */
export function saveCsv(rows: readonly (readonly string[])[], name: string) {
  saveFile(new Blob(["\uFEFF" + toCsv(rows)], { type: "text/csv;charset=utf-8" }), name)
}
