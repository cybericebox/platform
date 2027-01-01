import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ImageRegistrySettings, RegistryCheck } from "@/api/imageRegistry/settings"

const check = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }))
vi.mock("@/api/imageRegistry/settings", () => ({ checkImageRegistryNow: () => check() }))
vi.mock("@/components/ui/toast", () => ({ toast }))

import { ApiError } from "@/api/client"
import { ImageRegistryCard } from "./ImageRegistryCard"

const never: RegistryCheck = { State: "", CheckedAt: null, Reason: "", AttemptedAt: null, Failure: "" }
const ok: RegistryCheck = { ...never, State: "ok", CheckedAt: "2026-10-17T10:00:00Z", AttemptedAt: "2026-10-17T10:00:00Z" }
const broken = (reason: string): RegistryCheck => ({ ...ok, State: "broken", Reason: reason })
const unset: ImageRegistrySettings = { Configured: false, Provider: "", Repository: "", PullKeySet: false, PushCheck: never, PullCheck: never }
const set: ImageRegistrySettings = { ...unset, Configured: true, Provider: "ghcr", Repository: "icebox/images", PullKeySet: true, PushCheck: ok, PullCheck: ok }

function renderCard(settings: ImageRegistrySettings, canWrite = true) {
  const onChange = vi.fn()
  const view = render(<ImageRegistryCard settings={settings} canWrite={canWrite} onChange={onChange} />)
  return { onChange, ...view }
}
const fact = (name: string) => screen.getByText(name, { selector: "dt" }).nextElementSibling!

describe("ImageRegistryCard", () => {
  beforeEach(() => { vi.clearAllMocks() })

  it("shows where the images are and whether both keys work, with nothing to fill in", () => {
    const { container } = renderCard(set)
    expect(fact("Постачальник")).toHaveTextContent("GitHub Container Registry")
    expect(fact("Репозиторій")).toHaveTextContent("icebox/images")
    expect(fact("Ключ для запису")).toHaveTextContent(/^Працює, перевірено 17\.10\.26/)
    expect(fact("Ключ для читання")).toHaveTextContent(/^Працює, перевірено 17\.10\.26/)
    expect(container.querySelector("input, select, textarea, form")).toBeNull()
    // the only other button is the «?» of the card
    expect(screen.getAllByRole("button")).toHaveLength(2)
    expect(screen.getByRole("button", { name: "Перевірити зараз" })).toBeEnabled()
  })

  it("is one quiet line when no registry is set", () => {
    renderCard(unset)
    expect(screen.getByText("Реєстр не задано. Його задають під час встановлення платформи.")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it.each([
    ["unauthorized", /^Не працює: реєстр відхилив ключ \(/], ["not_found", /^Не працює: репозиторій не знайдено/],
    ["invalid_key", /^Не працює: ключ записано не в тому форматі/], ["password_too_long", /^Не працює: .*пароль/], ["anything", /^Не працює: реєстр відхилив ключ\./],
  ])("says why a key does not work (%s)", (reason, text) => {
    renderCard({ ...set, PushCheck: broken(reason) })
    expect(fact("Ключ для запису")).toHaveTextContent(text)
    expect(fact("Ключ для запису").firstElementChild).toHaveClass("text-destructive")
  })

  it("says that the write key reads when there is no read key", () => {
    renderCard({ ...set, PullKeySet: false, PullCheck: never })
    expect(fact("Ключ для читання")).toHaveTextContent("Окремого немає, стенди беруть образи ключем для запису")
  })

  it("keeps the last verdict and adds the attempt that gave none", () => {
    renderCard({ ...set, PushCheck: { ...ok, Failure: "unreachable", AttemptedAt: "2026-10-18T10:00:00Z" }, PullCheck: never })
    expect(fact("Ключ для запису")).toHaveTextContent(/^Працює.*Остання спроба .* не вдалася \(реєстр не відповідає\)/)
    expect(fact("Ключ для читання")).toHaveTextContent("Ще не перевірено")
  })

  it("checks now and hands the new result on", async () => {
    const next = { ...set, PushCheck: broken("unauthorized") }
    check.mockResolvedValue(next)
    const { onChange } = renderCard(set)
    fireEvent.click(screen.getByRole("button", { name: "Перевірити зараз" }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(next))
    expect(toast.success).toHaveBeenCalledWith("Ключі реєстру перевірено")
  })

  it("keeps what is shown when the check fails", async () => {
    check.mockRejectedValue(new ApiError(409, {}, "x", undefined, 72801))
    const { onChange } = renderCard(set)
    fireEvent.click(screen.getByRole("button", { name: "Перевірити зараз" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Реєстр образів не налаштований"))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Перевірити зараз" })).toBeEnabled()
  })

  it("has no button without the right to check", () => {
    renderCard(set, false)
    expect(screen.queryByRole("button", { name: "Перевірити зараз" })).toBeNull()
  })
})
