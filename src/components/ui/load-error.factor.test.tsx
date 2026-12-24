import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { apiGet, apiPost } from "@/api/client"
import { registerSecondFactorNeeded } from "@/lib/secondFactorNeeded"
import { LoadError } from "./load-error"

describe("a right that sleeps without a second factor", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it("opens the dialog for an action, never for reading a page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ Status: { Code: 63817 } }), { status: 403, headers: { "content-type": "application/json" } })))
    const tell = vi.fn()
    const off = registerSecondFactorNeeded(tell)
    await apiGet("/api/access/groups").catch(() => {})
    expect(tell).not.toHaveBeenCalled()
    await apiPost("/api/access/groups", {}).catch(() => {})
    expect(tell).toHaveBeenCalledTimes(1)
    off()
  })

  it("is said in the block itself, with the way to add a factor and nothing to retry", () => {
    render(<LoadError message="Не вдалося завантажити групи" error={{ status: 403, code: 63817 }} onRetry={() => {}} />)
    expect(screen.getByText("Потрібен другий фактор")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Відкрити безпеку" })).toBeInTheDocument()
    expect(screen.queryByText("Не вдалося завантажити групи")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Спробувати ще раз" })).not.toBeInTheDocument()
    expect(screen.queryByText(/63817/)).not.toBeInTheDocument()
  })
})
