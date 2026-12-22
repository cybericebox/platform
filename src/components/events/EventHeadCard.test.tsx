import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { EventHeadCard } from "./EventHeadCard"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const mocks = vi.hoisted(() => ({ set: vi.fn() }))
vi.mock("@/api/events/catalog", () => ({ setEventHead: mocks.set }))

const owned = { Email: "owner@example.com", FirstName: "", LastName: "", Assigned: true, Inactive: false, InvitedEmail: "" }
const invited = { ...owned, Email: "", Assigned: false, InvitedEmail: "typo@example.com" }

describe("EventHeadCard", () => {
  beforeEach(() => mocks.set.mockReset().mockResolvedValue({ Email: "right@example.com", Pending: true }))

  it("offers nothing to change once there is an owner", () => {
    render(<EventHeadCard eventID="e1" head={owned} editable onChanged={vi.fn()} />)
    expect(screen.getByText("admin.events.head.current")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("corrects the address of an invitation nobody took up", async () => {
    const changed = vi.fn()
    render(<EventHeadCard eventID="e1" head={invited} editable onChanged={changed} />)
    fireEvent.click(screen.getByRole("button", { name: "admin.events.head.correct" }))
    const field = screen.getByLabelText("admin.events.head.email")
    expect(field).toHaveValue("typo@example.com")
    fireEvent.change(field, { target: { value: "right@example.com" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.head.correct" }))
    await waitFor(() => expect(changed).toHaveBeenCalled())
    expect(mocks.set).toHaveBeenCalledWith("e1", "right@example.com")
  })
})
