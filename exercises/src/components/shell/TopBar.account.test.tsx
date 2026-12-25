import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { TopBar } from "./TopBar"

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }), useSelectedLayoutSegment: () => null }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ role: null, me: null, can: () => false }) }))
vi.mock("./AccessContext", () => ({ useExerciseAccess: () => ({ access: null }) }))
vi.mock("@/components/user-menus/InboxButton", () => ({ InboxButton: () => null }))
vi.mock("./RunningTestsMenu", () => ({ RunningTestsMenu: () => null }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

describe("TopBar without an account", () => {
  it("shows the neutral person in the avatar, not a «?»", () => {
    render(<TopBar />)
    const avatar = screen.getByRole("button", { name: "accountMenu.label" })
    expect(avatar.querySelector("svg.lucide-user")).not.toBeNull()
    expect(avatar.textContent).toBe("")
  })
})
