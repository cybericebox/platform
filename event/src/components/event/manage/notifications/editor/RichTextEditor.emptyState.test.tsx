// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, waitFor } from "@testing-library/react"
import { RichTextEditor } from "@ui/templates/editor/RichTextEditor"
import { defaultBlockForType, type RichTextBlock } from "@ui/templates/editor/emailBlocks"

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe("RichTextEditor with an empty stored state", () => {
  // A new rich text block, or one saved while empty, has a root without children.
  it("opens it as an empty paragraph and reports no editor error", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const onChange = vi.fn()
    const { content } = defaultBlockForType("rich_text") as RichTextBlock
    const view = render(<RichTextEditor value={content} onChange={onChange} />)
    await waitFor(() => expect(view.container.querySelector("[contenteditable] p")).toBeTruthy())
    expect(error).not.toHaveBeenCalled()
  })
})
