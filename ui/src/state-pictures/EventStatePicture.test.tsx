import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { EventStatePicture, type EventState } from "./EventStatePicture"

const STATES: EventState[] = ["before", "break", "hidden", "finished", "closed", "pending", "noTeam", "unsolved"]
const picture = () => document.querySelector("[data-state-picture=event]")!
const arc = () => document.querySelector(".arc")

afterEach(cleanup)

describe("EventStatePicture", () => {
  it.each(STATES)("draws %s as a decoration with no text of its own", (state) => {
    render(<EventStatePicture state={state} />)
    expect(picture().getAttribute("aria-hidden")).toBe("true")
    expect(picture().querySelector("svg")).not.toBeNull()
    expect(picture().textContent).toBe("")
  })

  it.each(["before", "break", "hidden"] as const)("shows %s a ring with the site's clock only when the share is known", (state) => {
    const { rerender } = render(<EventStatePicture state={state} clock="01:41:41" />)
    expect(arc()).toBeNull()
    expect(screen.queryByText("01:41:41")).toBeNull()
    rerender(<EventStatePicture state={state} share={0.55} clock="01:41:41" />)
    expect(arc()!.getAttribute("stroke-dasharray")).toBe("55.00000000000001 100")
    // live text, outside the drawing that is hidden from a screen reader
    expect(screen.getByText("01:41:41").closest("[aria-hidden]")).toBeNull()
  })

  it("never draws a ring for a made-up value, and none where a state has no time", () => {
    render(<><EventStatePicture state="before" share={Number.NaN} /><EventStatePicture state="finished" share={0.5} /></>)
    expect(arc()).toBeNull()
  })

  it("turns a fifth of the rows solid for each fifth passed, and closes the ring at zero", () => {
    const { rerender } = render(<EventStatePicture state="before" share={0.55} />)
    expect(picture().querySelectorAll("circle.ln")).toHaveLength(2)
    rerender(<EventStatePicture state="before" share={0.99} reached clock="00:00:00" />)
    expect(picture().querySelectorAll("circle.ln")).toHaveLength(5)
    expect(arc()!.getAttribute("stroke-dasharray")).toBe("100 100")
    expect(picture().querySelector("path.mark")).not.toBeNull()
    expect(screen.queryByText("00:00:00")).toBeNull()
  })
})
