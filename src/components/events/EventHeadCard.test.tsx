import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { EventHeadCard } from "./EventHeadCard"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const mocks = vi.hoisted(() => ({ set: vi.fn() }))
vi.mock("@/api/events/catalog", () => ({ setEventHead: mocks.set }))

const head = { Email: "old@example.com", FirstName: "", LastName: "", Assigned: true, Inactive: false, InvitedEmail: "" }

describe("EventHeadCard", () => {
  beforeEach(() => mocks.set.mockReset().mockResolvedValue({ Email: "new@example.com", Pending: false }))

  it("changes the head only with an address and a reason, the former head not kept by default", async () => {
    const changed = vi.fn()
    render(<EventHeadCard eventID="e1" head={head} editable onChanged={changed} />)
    fireEvent.click(screen.getByRole("button", { name: "admin.events.head.change" }))
    const confirm = () => screen.getByRole("button", { name: "admin.events.head.change" })
    expect(confirm()).toBeDisabled()
    fireEvent.change(screen.getByLabelText("admin.events.head.email"), { target: { value: "new@example.com" } })
    expect(confirm()).toBeDisabled()
    fireEvent.change(screen.getByLabelText("admin.events.head.reason"), { target: { value: "left" } })
    expect(screen.getByRole("switch")).not.toBeChecked()
    fireEvent.click(confirm())
    await waitFor(() => expect(changed).toHaveBeenCalled())
    expect(mocks.set).toHaveBeenCalledWith("e1", { Email: "new@example.com", KeepPrevious: false, Reason: "left" })
  })

  it("says there is no head and offers to appoint one", () => {
    render(<EventHeadCard eventID="e1" head={{ ...head, Email: "", Assigned: false, InvitedEmail: "late@example.com" }} editable onChanged={vi.fn()} />)
    expect(screen.getByText("admin.events.head.none")).toBeInTheDocument()
    expect(screen.getByText("admin.events.head.invited")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "admin.events.head.assign" })).toBeInTheDocument()
  })
})
