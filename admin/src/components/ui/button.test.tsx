import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { Button, buttonVariants } from "./button"
import { SaveButton } from "./save-button"
import { CREST_SRC } from "@/components/brand/Logo"

describe("Button busy", () => {
  it("names the running operation instead of the action, with the crest, and is disabled", () => {
    const { container, rerender } = render(<Button busy={false} busyLabel="Saving…"><svg data-testid="icon" />Save</Button>)
    const idle = screen.getByRole("button", { name: "Save" })
    expect(idle).toBeEnabled()
    expect(container.querySelector(".crest-loader")).not.toBeInTheDocument()

    rerender(<Button busy busyLabel="Saving…"><svg data-testid="icon" />Save</Button>)
    const busy = screen.getByRole("button", { name: "Saving…" })
    expect(busy).toBe(idle)
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute("aria-busy", "true")
    expect(container.querySelector(".crest-loader")).toBeInTheDocument()
    // The idle face stays in place, hidden, so the button keeps its width.
    expect(screen.getByTestId("icon").closest("[aria-hidden]")).toHaveAttribute("aria-hidden", "true")
  })

  it("keeps the busy label in the button before the work starts, so the width never jumps", () => {
    render(<Button busy={false} busyLabel="Sending…">Send</Button>)
    const button = screen.getByRole("button", { name: "Send" })
    expect(button.textContent).toContain("Sending…")
  })

  it("loads the crest before the button becomes busy and shows that same picture", () => {
    const { container, rerender } = render(<Button busy={false} busyLabel="Saving…">Save</Button>)
    const crest = container.querySelector("img")
    expect(crest).toHaveAttribute("src", CREST_SRC)
    expect(crest?.closest(".ib-btn__face")).toHaveAttribute("aria-hidden", "true")

    rerender(<Button busy busyLabel="Saving…">Save</Button>)
    expect(container.querySelector("img")).toBe(crest)
    expect(container.querySelectorAll("img")).toHaveLength(1)
  })

  it("renders no loader when idle", () => {
    const { container } = render(<Button>Save</Button>)
    expect(screen.getByRole("button")).toBeEnabled()
    expect(container.querySelector(".crest-loader")).not.toBeInTheDocument()
  })

  it("SaveButton says 'Saving' while saving", () => {
    render(<SaveButton dirty busy>admin.common.save</SaveButton>)
    expect(screen.getByRole("button", { name: "Зберігаємо…" })).toBeDisabled()
  })
})

describe("Icon button busy", () => {
  it("shows only the crest in the icon's place and keeps naming the operation", () => {
    const { container } = render(<Button size="icon" busy busyLabel="Opening…" aria-label="Open"><svg data-testid="icon" /></Button>)
    expect(screen.queryByTestId("icon")).not.toBeInTheDocument()
    expect(container.querySelector(".crest-loader")).toBeInTheDocument()
    expect(container.querySelector(".sr-only")).toHaveTextContent("Opening…")
  })
})

describe("Button on a fill", () => {
  it.each(["default", "destructive"] as const)("marks the %s variant, so its busy crest is lightened", (variant) => {
    expect(buttonVariants({ variant })).toContain("btn-on-fill")
  })

  it("leaves an outline button alone", () => {
    expect(buttonVariants({ variant: "outline" })).not.toContain("btn-on-fill")
  })
})
