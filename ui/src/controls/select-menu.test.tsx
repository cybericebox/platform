import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SelectMenu } from "./select-menu"

const options = ["one", "two", "three"].map((value) => ({ value, label: value }))
const open = () => fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" })
const item = (name: string) => screen.getByRole("menuitemradio", { name })

describe("our list opened by the keyboard", () => {
  it("starts on the chosen item and scrolls it into view", async () => {
    const shown = vi.fn()
    Element.prototype.scrollIntoView = shown
    render(<SelectMenu ariaLabel="n" value="three" options={options} onChange={() => {}} />)
    open()
    await waitFor(() => expect(item("three")).toHaveFocus())
    expect(shown.mock.contexts).toContain(item("three"))
  })

  it("starts on the first item when nothing is chosen", async () => {
    render(<SelectMenu ariaLabel="n" value="" options={options} onChange={() => {}} />)
    open()
    await new Promise((done) => setTimeout(done, 10))
    expect(item("one")).toHaveFocus()
  })
})
