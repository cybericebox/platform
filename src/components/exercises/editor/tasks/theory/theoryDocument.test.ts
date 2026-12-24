import { describe, expect, it } from "vitest"
import { createEditor } from "lexical"
import { HeadingNode, QuoteNode } from "@lexical/rich-text"
import { ListItemNode, ListNode } from "@lexical/list"
import { LinkNode } from "@lexical/link"
import { CodeNode } from "@lexical/code"
import { CopyBlockNode, VariableNode } from "@/components/editor/RichTextEditor"
import { contentToDTO, contentToForm } from "@/lib/editor/content"
import type { ContentDTO } from "@/api/exercises/model"
import { TheoryInsertNode } from "./InsertNode"
import { contentSignature, insertPlaces, joinBlocks, splitDocument } from "./theoryDocument"

const base = { direction: null, format: "" as const, indent: 0, version: 1 }
const text = (value: string) => ({ type: "text", version: 1, text: value, format: 0, detail: 0, mode: "normal", style: "" })
const paragraph = (value?: string) => ({ ...base, type: "paragraph", textFormat: 0, textStyle: "", children: value ? [text(value)] : [] })
const doc = (...children: object[]) => ({ root: { ...base, type: "root", children } })
const textBlock = (...children: object[]): ContentDTO => ({ Type: "text", Doc: doc(...children) })

const image: ContentDTO = { Type: "image", FileID: "f-image", Name: "a.png", Alt: "A" }
const video: ContentDTO = { Type: "video", FileID: "f-video", Name: "a.mp4", Title: "Film" }
const embed: ContentDTO = { Type: "embed", Provider: "vimeo", VideoID: "123456789", Title: "Talk" }
const file: ContentDTO = { Type: "file", FileID: "f-file", Name: "a.zip" }

/** Opens stored blocks in a real editor, as the form does, and saves them again. */
function roundTrip(blocks: ContentDTO[]): ContentDTO[] {
  const editor = createEditor({ nodes: [HeadingNode, QuoteNode, CodeNode, CopyBlockNode, ListNode, ListItemNode, LinkNode, VariableNode, TheoryInsertNode], onError: (error) => { throw error } })
  const state = editor.parseEditorState(JSON.stringify(joinBlocks(blocks.map(contentToForm))))
  return splitDocument(state.toJSON() as unknown as Record<string, unknown>).map(contentToDTO)
}

/** The nodes of the text blocks, without what the editor adds to their JSON. */
const words = (blocks: ContentDTO[]) => blocks.map((block) => (block.Type === "text" ? { Type: "text", text: JSON.stringify(block.Doc).match(/"text":"[^"]*"/g) } : block))

describe("one document from the blocks, the same blocks from the document", () => {
  it.each([["image", image], ["video", video], ["link", embed], ["file", file]])("keeps a lone %s, first and last", (_, block) => {
    expect(roundTrip([block])).toEqual([block])
    expect(words(roundTrip([textBlock(paragraph("before")), block]))).toEqual(words([textBlock(paragraph("before")), block]))
    expect(words(roundTrip([block, textBlock(paragraph("after"))]))).toEqual(words([block, textBlock(paragraph("after"))]))
  })

  it("keeps a mix, with inserts side by side", () => {
    const blocks = [textBlock(paragraph("one")), image, video, textBlock(paragraph("two"), paragraph(), paragraph("three")), embed, file]
    expect(words(roundTrip(blocks))).toEqual(words(blocks))
  })

  it("keeps the formatting of an old module: headings, lists, quotes, code and copy blocks", () => {
    const rich = textBlock(
      { ...base, type: "heading", tag: "h2", children: [text("Title")] },
      { ...base, type: "list", listType: "bullet", tag: "ul", start: 1, children: [{ ...base, type: "listitem", value: 1, children: [text("item")] }] },
      { ...base, type: "quote", children: [text("quote")] },
      { ...base, type: "code", children: [text("SELECT 1")] },
      { ...base, type: "copy-block", children: [text("curl")] },
    )
    const [saved] = roundTrip([rich])
    expect((saved.Doc as { root: { children: { type: string }[] } }).root.children.map((node) => node.type)).toEqual(["heading", "list", "quote", "code", "copy-block"])
    expect(words([saved])).toEqual(words([rich]))
  })

  it("joins neighbouring text blocks into one without losing a paragraph", () => {
    expect(words(roundTrip([textBlock(paragraph("a")), textBlock(paragraph("b")), file]))).toEqual(words([textBlock(paragraph("a"), paragraph("b")), file]))
  })

  it("keeps a document the editor cannot open exactly as it is", () => {
    const foreign: ContentDTO = { Type: "text", Doc: doc({ ...base, type: "table", children: [] }) }
    const blocks = [textBlock(paragraph("a")), foreign, textBlock(paragraph("b"))]
    const saved = roundTrip(blocks)
    expect(saved[1]).toEqual(foreign)
    expect(words(saved)).toHaveLength(3)
    expect(insertPlaces(blocks.map(contentToForm))).toEqual([1])
  })

  it("stores nothing for an empty document", () => {
    expect(roundTrip([])).toEqual([])
    expect(roundTrip([textBlock(paragraph())])).toEqual([])
  })

  it("names the places of the inserts in the stored list", () => {
    expect(insertPlaces([textBlock(paragraph("a")), image, textBlock(paragraph("b")), file].map(contentToForm))).toEqual([1, 3])
  })

  it("compares blocks without their form keys and key order", () => {
    const one = contentToForm(image, 0)
    expect(contentSignature([{ ...one, Key: "other" }])).toBe(contentSignature([one]))
    expect(contentSignature([contentToForm(textBlock(paragraph("a")), 0)])).toBe(contentSignature([contentToForm({ Type: "text", Doc: { root: { ...doc(paragraph("a")).root } } }, 5)]))
  })
})
