import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { UploadField } from "./upload-field"

const file = new File(["x"], "a.png", { type: "image/png" })
const props = { id: "logo", title: "Logo", format: "PNG", shape: "logo" as const, accept: "image/png", onSelect: () => {} }

describe("the image upload field", () => {
  it("takes a dropped file when empty", () => {
    const onSelect = vi.fn()
    const view = render(<UploadField {...props} onSelect={onSelect} />)
    expect(view.container.querySelector("[data-state=empty]")).not.toBeNull()
    fireEvent.dragEnter(view.container.querySelector(".ib-upload__box")!)
    expect(view.container.querySelector("[data-state=over]")).not.toBeNull()
    fireEvent.drop(view.container.querySelector(".ib-upload__box")!, { dataTransfer: { files: [file] } })
    expect(onSelect).toHaveBeenCalledWith(file)
  })

  it("takes no file while it is busy, and offers no removing", () => {
    const onSelect = vi.fn()
    const view = render(<UploadField {...props} src="/a.png" busy progress={42} onSelect={onSelect} onRemove={() => {}} />)
    fireEvent.drop(view.container.querySelector(".ib-upload__box")!, { dataTransfer: { files: [file] } })
    expect(onSelect).not.toHaveBeenCalled()
    expect(view.container.querySelector("#logo")).toBeDisabled()
    expect(view.container.textContent).toContain("42")
    expect(view.container.querySelector(".ib-upload__remove")).toBeNull()
  })

  it("removes by a red bin with our tooltip, never the browser's", () => {
    const onRemove = vi.fn()
    const view = render(<UploadField {...props} src="/a.png" onRemove={onRemove} />)
    const bin = view.container.querySelector<HTMLButtonElement>(".ib-upload__remove")!
    expect(bin).toHaveClass("ib-btn--danger-icon")
    expect(bin.getAttribute("aria-label")).toContain("Logo")
    expect(view.container.querySelector("[title]")).toBeNull()
    fireEvent.click(bin)
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it("draws a picture only from a blob, an https address or this site", () => {
    const shown = (src: string) => render(<UploadField {...props} src={src} />).container.querySelector("img")?.getAttribute("src") ?? null
    expect(shown("blob:https://site.example/1")).toBe("blob:https://site.example/1")
    expect(shown("https://media.example/a.png")).toBe("https://media.example/a.png")
    expect(shown("/a.png")).toBe(window.location.origin + "/a.png")
    expect(shown("javascript:alert(1)")).toBeNull()
    expect(shown("data:image/svg+xml,<svg/>")).toBeNull()
    expect(shown("http://media.example/a.png")).toBeNull()
  })

  it("says why a file was refused, at the field", () => {
    render(<UploadField {...props} error="Too big" />)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("Too big")
    expect(document.getElementById("logo")).toHaveAttribute("aria-describedby", alert.id)
  })
})
