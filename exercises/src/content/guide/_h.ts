// Small builders for the guide pages (both languages; ./en/_h.ts gives them the English table chrome). They only assemble trusted static markup; no user data goes through them.

/** The brand name with non-breaking spaces: it never wraps. */
export const BRAND = "Cyber ICE Box"

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" }

/** Escapes text for HTML. */
export const esc = (text: string): string => text.replace(/[&<>]/g, (ch) => ESC[ch])

/** Inline code. */
export const c = (text: string): string => `<code>${esc(text)}</code>`

/** A block of code in the guide's monospace frame. */
export const pre = (text: string): string => `<pre class="g-tree">${esc(text)}</pre>`

/** A bulleted list; items are html. */
export const ul = (items: string[]): string => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`

/** A numbered list; items are html. */
export const ol = (items: string[]): string => `<ol>${items.map((item) => `<li>${item}</li>`).join("")}</ol>`

/** A coloured note. A leading <strong>…</strong> is its title and stands on its own line; warn (yellow) is for a limit the author must not miss. */
export const note = (kind: "note" | "ok" | "warn" | "rec", html: string): string =>
  `<div class="g-callout g-callout--${kind}">${html.replace(/^<strong>([\s\S]*?)\.?<\/strong>\s*/, '<b class="g-callout__title">$1</b>')}</div>`

/** Terms with their explanations, one under another: the way to define things instead of a paragraph with bold words. Both are html. */
export const terms = (list: [term: string, text: string][]): string =>
  `<dl class="g-terms">${list.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join("")}</dl>`

/** Numbered steps of one procedure: a title and what to do. Both are html. */
export const stages = (list: [title: string, text: string][]): string =>
  `<ol class="g-stages">${list.map(([title, text]) => `<li><b>${title}</b><span>${text}</span></li>`).join("")}</ol>`

/** Several short lines in one table cell. */
export const lines = (...items: string[]): string => items.map((item) => `<span class="g-line">${item}</span>`).join("")

/** A cell with a lead line and bulleted items. */
export const items = (head: string, ...list: string[]): string => `<span class="g-line g-line--head">${head}</span>${list.map((item) => `<span class="g-line g-line--item">${item}</span>`).join("")}`

/** The first cell of a field table: the label in the editor and where it sits. */
export const field = (label: string, where?: string): string => `<b class="g-label">${label}</b>${where ? `<small class="g-where">${where}</small>` : ""}`

/** A table. Cells and headers are html. */
export function table(head: string[], rows: string[][], label = "Таблиця"): string {
  const th = head.map((cell) => `<th>${cell}</th>`).join("")
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")
  return `<div class="g-tablewrap" role="region" tabindex="0" aria-label="${label}"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`
}

/** Rows of [label in the editor, key in the file, what it is, values and limits]; the key stands under the label, so the text has room. */
export const fieldRows = (rows: string[][]): string[][] => rows.map(([label, key, ...rest]) => [`${label}<span class="g-key">${key.replace(/\.(?=[a-z])/g, ".<wbr>")}</span>`, ...rest])

/** The usual table of fields. */
export const fieldTable = (rows: string[][]): string => table(["Поле і ключ у файлі", "Що це", "Значення і межі"], fieldRows(rows))

/** The text used in cells for a key that exists only in the file. */
export const fileOnly = `<span class="g-muted">немає в редакторі</span>`

const ARROW = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`

/** A numbered step link of the overview. */
export const step = (n: number, href: string, title: string, text: string): string =>
  `<li><a class="g-step" href="${href}"><span class="g-step__n">${n}</span><span><b>${title}</b><span class="d">${text}</span></span>${ARROW}</a></li>`
