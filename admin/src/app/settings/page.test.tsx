import { describe, expect, it, vi } from "vitest"
import { render } from "@testing-library/react"
import Page from "./page"

const replace = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }))

describe("/settings", () => {
  it("opens the mail tab", () => {
    render(<Page />)
    expect(replace).toHaveBeenCalledWith("/settings/mail")
  })
})
