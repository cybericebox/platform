/**
 * theoryDocument.ts — one document for the author, the stored blocks for everyone else. Opening glues the blocks into one
 * editor document (a picture, film, link or file is an insert between the paragraphs); saving cuts it at the inserts.
 */
import { emptyBlock, type ContentFormValues } from "@/lib/editor/content"

export const INSERT_TYPE = "theory-insert"

type Json = Record<string, unknown>

// What the editor registers (RichTextEditor). A document with anything else is not opened: it would be lost on the first edit.
const KNOWN_NODES = new Set(["root", "paragraph", "text", "linebreak", "tab", "heading", "quote", "list", "listitem", "link", "code", "copy-block", "variable"])

const childrenOf = (doc: Json | null): Json[] | null => {
  const children = (doc?.root as Json | undefined)?.children
  return Array.isArray(children) ? (children as Json[]) : null
}

const supported = (node: Json): boolean => KNOWN_NODES.has(String(node.type)) && (!Array.isArray(node.children) || (node.children as Json[]).every(supported))

/** A text block the editor cannot open stays as it is, as an insert the author can only move or remove. */
const isOpaque = (block: ContentFormValues): boolean => {
  if (block.Type !== "text" || block.Doc === null) return false
  const children = childrenOf(block.Doc)
  return !children || !children.every(supported)
}

const isBlank = (node: Json): boolean => node.type === "paragraph" && !(Array.isArray(node.children) && node.children.length)

const paragraph = (): Json => ({ type: "paragraph", version: 1, children: [], direction: null, format: "", indent: 0 })

export function joinBlocks(blocks: ContentFormValues[]): Json {
  const children = blocks.flatMap((block): Json[] =>
    block.Type !== "text" || isOpaque(block) ? [{ type: INSERT_TYPE, version: 1, block }] : childrenOf(block.Doc) ?? [])
  // A line to write in: in an empty document and after an insert at the end. Blank lines alone are not stored.
  const last = children[children.length - 1]
  if (!last || last.type === INSERT_TYPE) children.push(paragraph())
  return { root: { type: "root", version: 1, format: "", indent: 0, direction: null, children } }
}

export function splitDocument(doc: Json): ContentFormValues[] {
  const root = doc.root as Json
  const blocks: ContentFormValues[] = []
  let run: Json[] = []
  let texts = 0
  const flush = () => {
    if (run.some((node) => !isBlank(node))) blocks.push({ ...emptyBlock("text"), Key: `text_${texts++}`, Doc: { root: { ...root, children: run } } })
    run = []
  }
  for (const node of childrenOf(doc) ?? []) {
    if (node.type !== INSERT_TYPE) { run.push(node); continue }
    flush()
    blocks.push(node.block as ContentFormValues)
  }
  flush()
  return blocks
}

/** The places of the inserts in the stored list, in document order: the server names a block by its place. */
export function insertPlaces(blocks: ContentFormValues[]): number[] {
  return blocks.flatMap((block, index) => (block.Type !== "text" || isOpaque(block) ? [index] : []))
}

const sorted = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(sorted)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Json).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)]))
      : value

/** What a list of blocks says, without the form-only keys and whatever the order of the keys of a stored document. */
export const contentSignature = (blocks: ContentFormValues[]) => JSON.stringify(sorted(blocks.map((block) => ({ ...block, Key: undefined }))))
