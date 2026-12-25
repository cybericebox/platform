import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ShellFrame } from "./ShellFrame"

describe("the shell before the session is known", () => {
  it("has the column, the bar with two places and a loader in the content area, and nothing to press or to learn", () => {
    const html = renderToStaticMarkup(<ShellFrame />)
    expect(html).toContain("data-frame-side")
    expect(html).toContain("data-frame-bar")
    expect(html.match(/data-placeholder/g)).toHaveLength(3) // the side menu foot, and the bell and the avatar of the phone bar
    expect(html).toContain("loading-area")
    expect(html).not.toContain("loading-area-page")
    expect(html).not.toContain("<button")
    expect(html).not.toContain("<nav")
  })
})
