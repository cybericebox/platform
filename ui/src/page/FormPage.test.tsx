import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { FormCard, FormPage, FormRow } from "./FormPage"

describe("a form page", () => {
  it("names each card as a region and submits from a button that stands outside it", () => {
    const onSubmit = vi.fn((event) => event.preventDefault())
    render(<>
      <button type="submit" form="time">Save</button>
      <FormPage id="time" onSubmit={onSubmit}>
        <FormCard title="Participants" help="When they get in"><FormRow><input aria-label="From" /><input aria-label="To" /></FormRow></FormCard>
      </FormPage>
    </>)
    expect(within(screen.getByRole("region", { name: "Participants" })).getAllByRole("textbox")).toHaveLength(2)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})
