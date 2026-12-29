/**
 * variableUtils.ts — variable-pill serialization for the notification template editor.
 *
 * Storage formats:
 *   Bare   {{Name}}   — email block-body fields (Go block renderer: vars[varName])
 *   Dotted {{.Name}}  — subject / preheader (Go text/template: {{.Var}})
 *
 * Every serialize/parse function accepts `opts?: { dotted?: boolean }` and
 * emits or parses the matching token form.  The pill span is identical in both
 * modes — the dot only appears inside the raw token string.
 *
 * Reading is lenient: a token is `{{Name}}`, `{{.Name}}`, `{{ Name }}` or
 * `{{ .Name }}` in either field kind (the backend substitutes all of them).
 * Writing keeps the field's canonical form.  A name outside the field's
 * variable list becomes an INVALID pill (flagged, red) instead of staying
 * plain text; while the list is empty (not loaded yet) nothing is converted.
 *
 * Security: variable names are constrained to \w+ (alphanumeric + _).
 * Literal text passed through rawToHtml is always HTML-escaped.
 * This editor is admin-only; content is authored by admins.
 */

import { t } from "@host/i18n/t"
import { stripTags } from "@host/utils/stripTags"

export type VariableDef = { name: string; description?: string; example?: string }

/** Any accepted spelling of a variable token; group 1 is the name. */
export const VARIABLE_TOKEN = /\{\{\s*\.?\s*([A-Za-z_]\w*)\s*\}\}/

/** Read actual template strings and Lexical variable nodes; JSON syntax is never message content. */
export function inspectTemplate(value: unknown): { texts: string[]; variables: string[] } {
  const texts: string[] = []
  const variables = new Set<string>()
  function visit(node: unknown) {
    if (typeof node === 'string') {
      texts.push(node)
      for (const match of node.matchAll(new RegExp(VARIABLE_TOKEN.source, 'g'))) variables.add(match[1])
    } else if (Array.isArray(node)) {
      node.forEach(visit)
    } else if (node && typeof node === 'object') {
      const record = node as Record<string, unknown>
      if (record.type === 'variable' && typeof record.varName === 'string') variables.add(record.varName)
      Object.values(record).forEach(visit)
    }
  }
  visit(value)
  return { texts, variables: [...variables] }
}

// ── HTML escaping ─────────────────────────────────────────────────────────────

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// ── Pill helpers ──────────────────────────────────────────────────────────────

export const INVALID_PILL_CLASS = 'var-pill-invalid'

export function unknownVariableHint(name: string): string {
  return t('ui.tpl.editor.unknownVariable', { name })
}

function pillHtml(name: string, invalid = false): string {
  // data-var holds the canonical name (no dot); pill text is just the name.
  if (invalid) {
    return `<span class="var-pill ${INVALID_PILL_CLASS}" data-var="${name}" data-invalid="true" tabindex="0" contenteditable="false">${name}</span>`
  }
  return `<span class="var-pill" data-var="${name}">${name}</span>`
}

/**
 * Replace var-pill spans with the appropriate raw token.
 * Uses data-var as the canonical source — not the span's text content.
 */
function stripPills(html: string, opts?: { dotted?: boolean }): string {
  const prefix = opts?.dotted ? '.' : ''
  return html.replace(
    /<span[^>]*data-var="(\w+)"[^>]*>[\s\S]*?<\/span>/g,
    `{{${prefix}$1}}`,
  )
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Convert a raw string with variable tokens to pill-HTML for display in a
 * contentEditable.
 *
 * - Known variables (present in `variables`) become pill spans.
 * - Unknown names become INVALID pills (flagged) — but only once the list is
 *   loaded; with an empty list tokens stay escaped plain text.
 * - All non-token literal text is HTML-escaped.
 *
 * Idempotent: existing pill spans are stripped to tokens first.
 */
export function rawToHtml(
  raw: string,
  variables: string[],
  opts?: { dotted?: boolean },
): string {
  const known = new Set(variables)
  // Strip any existing pills so calling rawToHtml twice is safe.
  const plain = stripPills(raw ?? '', opts)

  const tokenRe = new RegExp(VARIABLE_TOKEN.source, 'g')

  const parts: string[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRe.exec(plain)) !== null) {
    // Escape everything before this token.
    parts.push(escapeHtml(plain.slice(lastIndex, match.index)))

    const name = match[1]
    if (known.has(name)) {
      parts.push(pillHtml(name))
    } else if (known.size > 0) {
      parts.push(pillHtml(name, true))
    } else {
      // List not loaded yet — leave as escaped plain text.
      parts.push(escapeHtml(match[0]))
    }
    lastIndex = tokenRe.lastIndex
  }

  // Escape any trailing text after the last token.
  parts.push(escapeHtml(plain.slice(lastIndex)))

  return parts.join('')
}

/**
 * Convert var-pill spans back to raw tokens, preserving all other HTML markup.
 * Use for rich-text body fields that may contain bold/italic/links.
 */
export function htmlToRaw(html: string, opts?: { dotted?: boolean }): string {
  return stripPills(html, opts).replace(/\u200B/g, '')
}

/**
 * Convert var-pill spans to raw tokens, strip all other HTML tags, and
 * collapse to a single trimmed line.
 * Use for single-line fields (subject, preheader).
 */
export function htmlToRawSingleLine(
  html: string,
  opts?: { dotted?: boolean },
): string {
  return stripTags(stripPills(html, opts).replace(/<br\s*\/?>/gi, ''))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\u200B/g, '')
    .trim()
}

/**
 * Insert a variable pill at the current caret position in the focused
 * contentEditable element, replacing the `{{` trigger (and any partial word
 * typed after it).
 *
 * Returns true on success, false if the trigger was not found near the cursor
 * or no valid selection exists.
 */
export function insertVariablePill(name: string): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false

  const range = sel.getRangeAt(0)
  const node = range.startContainer
  if (node.nodeType !== Node.TEXT_NODE) return false

  const text = node.textContent ?? ''
  const offset = range.startOffset
  const before = text.slice(0, offset)
  const triggerMatch = before.match(/\{\{(\w*)$/)
  if (!triggerMatch) return false
  const triggerIdx = before.length - triggerMatch[0].length

  const pill = document.createElement('span')
  pill.className = 'var-pill'
  pill.setAttribute('data-var', name)
  pill.setAttribute('contenteditable', 'false')
  pill.textContent = name

  const deleteRange = document.createRange()
  deleteRange.setStart(node, triggerIdx)
  deleteRange.setEnd(node, offset)
  deleteRange.deleteContents()
  deleteRange.insertNode(pill)

  // Zero-width space gives the cursor a text node to land in after the pill.
  const spacer = document.createTextNode('​')
  pill.after(spacer)

  const cursor = document.createRange()
  cursor.setStartAfter(spacer)
  cursor.collapse(true)
  sel.removeAllRanges()
  sel.addRange(cursor)

  return true
}

/**
 * Turn a just-typed complete token (`{{name}}`, `{{.name}}`, `{{ name }}`)
 * that ends at the caret into a pill: valid for a name in `known`, INVALID
 * otherwise.  Does nothing while `known` is empty (list not loaded).
 *
 * Returns true when a pill was inserted.
 */
export function convertTypedToken(known: string[]): boolean {
  if (known.length === 0) return false
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false

  const range = sel.getRangeAt(0)
  const node = range.startContainer
  if (node.nodeType !== Node.TEXT_NODE) return false

  const text = node.textContent ?? ''
  const offset = range.startOffset
  const before = text.slice(0, offset)
  const match = new RegExp(`${VARIABLE_TOKEN.source}$`).exec(before)
  if (!match) return false

  const name = match[1]
  const invalid = !known.includes(name)
  const pill = document.createElement('span')
  pill.className = invalid ? `var-pill ${INVALID_PILL_CLASS}` : 'var-pill'
  pill.setAttribute('data-var', name)
  pill.setAttribute('contenteditable', 'false')
  if (invalid) {
    pill.setAttribute('data-invalid', 'true')
    pill.tabIndex = 0
  }
  pill.textContent = name

  const deleteRange = document.createRange()
  deleteRange.setStart(node, match.index)
  deleteRange.setEnd(node, offset)
  deleteRange.deleteContents()
  deleteRange.insertNode(pill)

  const spacer = document.createTextNode('\u200B')
  pill.after(spacer)

  const cursor = document.createRange()
  cursor.setStartAfter(spacer)
  cursor.collapse(true)
  sel.removeAllRanges()
  sel.addRange(cursor)
  return true
}
