import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ShellFrame } from "./ShellFrame"

describe("the shell before the session is known", () => {
  it("has the column with the account places, the phone bar with two more and a loader in the content area, and nothing to press or to learn", () => {
    const html = renderToStaticMarkup(<ShellFrame />)
    expect(html).toContain("data-frame-side")
    expect(html).toContain("data-frame-bar")
    expect(html.match(/data-placeholder/g)).toHaveLength(3)
    // The bar is the phone's only: on a wide screen the column carries the bell and the account.
    expect(html).toMatch(/<header data-frame-bar[^>]*md:hidden!/)
    expect(html).toContain("loading-area")
    expect(html).not.toContain("loading-area-page")
    expect(html).not.toContain("<button")
    expect(html).not.toContain("<nav")
  })
})
