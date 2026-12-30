import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ObjectPage } from "./Pages"

describe("an object page", () => {
  it("stands as title, facts, tabs and content", () => {
    const { container } = render(<ObjectPage head={<h1>Person</h1>} facts={[{ label: "Mail", value: "a@example.test" }]} tabs={<nav aria-label="Tabs" />}>content</ObjectPage>)
    expect(screen.getByRole("term")).toHaveTextContent("Mail")
    expect([...container.firstElementChild!.children].map((node) => node.tagName)).toEqual(["H1", "DL", "NAV", "DIV"])
  })
})
