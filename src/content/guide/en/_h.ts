// The builders of ../_h with the English table chrome.
import { table as base } from "../_h"

export { BRAND, c, esc, field, items, lines, note, ol, pre, step, ul } from "../_h"

/** A table. Cells and headers are html. */
export const table = (head: string[], rows: string[][]): string => base(head, rows, "Table")

/** The usual four-column table: the label in the editor, the key in the file, what it is, values and limits. */
export const fieldTable = (rows: string[][]): string => table(["Field in the editor", "Key in the file", "What it is", "Values and limits"], rows)

/** The text used in cells for a key that exists only in the file. */
export const fileOnly = `<span class="g-muted">not in the editor</span>`
