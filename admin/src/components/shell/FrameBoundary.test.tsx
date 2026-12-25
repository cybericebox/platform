import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { FrameBoundary } from "./FrameBoundary"

function Broken(): never {
  throw new Error("frame broke")
}

describe("FrameBoundary", () => {
  it("shows the frame while it renders", () => {
    render(<FrameBoundary content={<p>error text</p>}><nav>frame</nav></FrameBoundary>)
    expect(screen.getByText("frame")).toBeInTheDocument()
    expect(screen.queryByText("error text")).not.toBeInTheDocument()
  })

  it("a throwing frame leaves a plain bar with the logo link home and the same error text", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    render(<FrameBoundary content={<p>error text</p>}><Broken /></FrameBoundary>)
    expect(screen.getByRole("banner")).toHaveClass("ib-topbar")
    expect(screen.getAllByRole("link", { name: "CyberICEBox" }).map((link) => link.getAttribute("href"))).toContain("/")
    expect(screen.getByRole("main")).toHaveTextContent("error text")
    log.mockRestore()
  })
})
