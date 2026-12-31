import { render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { useCardPending } from "./cardPending"
import { SettingsPage } from "./SettingsPage"

vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: () => true, isLoading: false, permissions: ["*"] }) }))
vi.mock("next/navigation", () => ({ usePathname: () => "/settings/mail" }))

function Card({ pending, name }: { pending: boolean; name: string }) {
  useCardPending(pending)
  return <section data-testid={name}>{name}</section>
}

describe("a settings page", () => {
  it("shows its cards together, when the last one has its data, and then keeps them", async () => {
    const page = (first: boolean, second: boolean) => <SettingsPage><Card name="first" pending={first} /><Card name="second" pending={second} /></SettingsPage>
    const view = render(page(true, true))
    const cards = () => screen.getByTestId("first").parentElement!
    expect(cards()).toHaveClass("invisible")
    view.rerender(page(false, true))
    expect(cards()).toHaveClass("invisible")
    view.rerender(page(false, false))
    await waitFor(() => expect(cards()).not.toHaveClass("invisible"))
    view.rerender(page(true, false))
    expect(cards()).not.toHaveClass("invisible")
  })
})
