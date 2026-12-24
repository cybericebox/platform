import { describe, expect, it } from "vitest"
import { render } from "@testing-library/react"
import { Markdown, parseBlocks } from "./Markdown"

describe("parseBlocks", () => {
  it("splits paragraphs, lists and code", () => {
    const blocks = parseBlocks("one\ntwo\n\n- a\n- b\n\n1. x\n2. y\n\n```\ncode **here**\n```\nlast")
    expect(blocks).toEqual([
      { kind: "text", lines: ["one", "two"] },
      { kind: "list", ordered: false, items: ["a", "b"] },
      { kind: "list", ordered: true, items: ["x", "y"] },
      { kind: "code", lines: ["code **here**"] },
      { kind: "text", lines: ["last"] },
    ])
  })

  it("shows an unfinished code block as code", () => {
    expect(parseBlocks("```\nhalf")).toEqual([{ kind: "code", lines: ["half"] }])
  })
})

describe("Markdown", () => {
  it("marks bold, italic and inline code", () => {
    const { container } = render(<Markdown text={"a **b** *c* `d`"} />)
    expect(container.querySelector("strong")?.textContent).toBe("b")
    expect(container.querySelector("em")?.textContent).toBe("c")
    expect(container.querySelector("code")?.textContent).toBe("d")
  })

  it("shows markup the model writes as text, never as elements", () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)"> <script>bad()</script>'} />)
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector("script")).toBeNull()
    expect(container.textContent).toContain("<script>bad()</script>")
  })
})

it("shows a quoted text as a quote", () => {
  const { container } = render(<Markdown text={"Умова:\n\n> перший рядок\n> другий"} />)
  expect(container.querySelector("blockquote")?.textContent).toBe("перший рядокдругий")
})
