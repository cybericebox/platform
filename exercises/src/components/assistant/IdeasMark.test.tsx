import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { IdeasLoading, IdeasMark } from "./IdeasMark"

describe("the mark of picking ideas", () => {
  it("draws three cards as a decoration", () => {
    const { container } = render(<IdeasMark />)
    const mark = container.querySelector('[data-ideas-mark="cards"]')!
    expect(mark.getAttribute("aria-hidden")).toBe("true")
    expect(mark.querySelectorAll("rect.im-card")).toHaveLength(3)
  })

  it("names what is awaited, in the place of the crest loader", () => {
    const { container } = render(<IdeasLoading message="Picking ideas" />)
    expect(screen.getByRole("status").textContent).toBe("Picking ideas")
    expect(container.querySelector(".loading-area-compact .crest-loader-auto [data-ideas-mark]")).not.toBeNull()
  })
})
