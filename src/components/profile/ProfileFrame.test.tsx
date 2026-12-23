import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ProfileFrame } from "./ProfileFrame"

describe("the profile before its scripts run", () => {
  it("has the bar with the places of the bell and the avatar, and a loader only in the content area", () => {
    const html = renderToStaticMarkup(<ProfileFrame />)
    expect(html).toContain("data-topbar")
    expect(html.match(/data-placeholder/g)).toHaveLength(2)
    expect(html).toContain("loading-area")
    expect(html).not.toContain("loading-area-page")
    // nothing to press and nothing about an account
    expect(html).not.toContain("<button")
    expect(html).not.toContain("<h1")
  })
})
