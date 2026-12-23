// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("@/api/exercises/catalog", () => ({ duplicateExercise: vi.fn() }))

import { duplicateExercise } from "@/api/exercises/catalog"
import { canDuplicate } from "@/lib/exerciseRights"
import { copyName, DuplicateDialog } from "./DuplicateDialog"

afterEach(() => { cleanup(); vi.resetAllMocks() })

describe("a copy of a module", () => {
  it("is named after the original within the limit of a name", () => {
    expect(copyName("Incident")).toBe("Incident (копія)")
    expect([...copyName("a".repeat(50))]).toHaveLength(50)
  })

  it("is made after the question and opens", async () => {
    vi.mocked(duplicateExercise).mockResolvedValue({ ID: "new-id" } as never)
    const close = vi.fn()
    render(<DuplicateDialog module={{ ID: "old", Name: "Incident" }} onClose={close} />)
    fireEvent.click(screen.getByRole("button", { name: "Дублювати" }))
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect(duplicateExercise).toHaveBeenCalledWith("old", "Incident (копія)")
    expect(close).toHaveBeenCalled()
  })

  it("is offered only to who reads the module in full and creates where it lives", () => {
    const admin = { IsAdmin: true, CanCreateCatalog: true, Events: [] } as never
    const viewer = { IsAdmin: true, CanCreateCatalog: false, Events: [] } as never
    const catalog = { Scope: "catalog", OwnerEventID: null } as never
    expect(canDuplicate(catalog, admin)).toBe(true)
    expect(canDuplicate(catalog, viewer)).toBe(false)
    expect(canDuplicate({ Scope: "event", OwnerEventID: "e1" } as never, { IsAdmin: false, CanCreateCatalog: false, Events: [{ ID: "e1", CanWrite: true }] } as never)).toBe(true)
  })
})
