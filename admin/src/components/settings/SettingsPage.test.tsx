import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { CardActions } from "./CardActions"
import { SettingsPage } from "./SettingsPage"

vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: () => true, isLoading: false, permissions: ["*"] }) }))
vi.mock("@/components/rbac/RequirePermission", () => ({ RequirePermission: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock("next/navigation", () => ({ usePathname: () => "/settings/mail" }))

describe("the one Save of a settings page", () => {
  it("stands in the head, waits for a change and saves only the changed cards", () => {
    const first = vi.fn(), second = vi.fn(), cancel = vi.fn()
    const page = (changed: boolean) => <SettingsPage>
      <CardActions dirty={changed} onSave={first} onCancel={cancel} />
      <CardActions dirty={false} onSave={second} onCancel={vi.fn()} />
    </SettingsPage>
    const view = render(page(false))
    const save = () => screen.getByRole("button", { name: "Зберегти" })
    expect(save()).toBeDisabled()
    view.rerender(page(true))
    expect(screen.getAllByRole("button", { name: "Зберегти" })).toHaveLength(1)
    fireEvent.click(save())
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole("button", { name: "Ще дії" }), { key: "Enter" })
    fireEvent.click(screen.getByRole("menuitem", { name: "Скасувати зміни" }))
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})
