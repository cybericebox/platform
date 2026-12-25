// The builders of ../_h with the English table chrome.
import { fieldRows, table as base } from "../_h"

export { BRAND, c, esc, field, items, lines, note, ol, pre, stages, step, terms, ul } from "../_h"

/** A table. Cells and headers are html. */
export const table = (head: string[], rows: string[][]): string => base(head, rows, "Table")

/** The usual table of fields (see fieldRows). */
export const fieldTable = (rows: string[][]): string => table(["Field and key in the file", "What it is", "Values and limits"], fieldRows(rows))

/** The text used in cells for a key that exists only in the file. */
export const fileOnly = `<span class="g-muted">not in the editor</span>`
