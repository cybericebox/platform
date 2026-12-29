import {render, screen} from "@testing-library/react"
import {describe, expect, it} from "vitest"
import {Breadcrumbs} from "@ui/controls/breadcrumbs"

// On a phone the path is wider than the bar: every name is cut in its own place, never drawn over the next one.
describe("a path that does not fit", () => {
    it("cuts every name with an ellipsis", () => {
        render(<Breadcrumbs items={[{label: "Panel", href: "/"}, {label: "Events", href: "/events"}, {label: "A long name"}]} />)
        for (const link of screen.getAllByRole("link")) expect(link).toHaveClass("truncate")
        expect(screen.getByText("A long name")).toHaveClass("truncate")
    })
})
