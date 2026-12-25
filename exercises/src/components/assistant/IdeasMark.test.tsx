import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { IDEAS_MARK, IdeasLoading, IdeasMark } from "./IdeasMark"

describe("the mark of picking ideas", () => {
  it.each(["net", "device", "crest"] as const)("draws the %s variant as a decoration", (variant) => {
    const { container } = render(<IdeasMark variant={variant} />)
    const mark = container.querySelector(`[data-ideas-mark="${variant}"]`)!
    expect(mark.getAttribute("aria-hidden")).toBe("true")
    expect(mark.querySelectorAll("path,circle").length).toBeGreaterThan(3)
  })

  it("names what is awaited, in the place of the crest loader", () => {
    const { container } = render(<IdeasLoading message="Picking ideas" />)
    expect(screen.getByRole("status").textContent).toBe("Picking ideas")
    expect(container.querySelector(".loading-area-compact .crest-loader-auto [data-ideas-mark]")?.getAttribute("data-ideas-mark")).toBe(IDEAS_MARK)
  })
})
