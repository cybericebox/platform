import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ImageRegistrySettings, RegistryCheck } from "@/api/imageRegistry/settings"

const save = vi.fn()
const clear = vi.fn()
const list = vi.fn()
const check = vi.fn()
vi.mock("@/api/imageRegistry/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/imageRegistry/settings")>()),
  saveImageRegistrySettings: (input: unknown) => save(input),
  clearImageRegistrySettings: () => clear(),
  listImageRegistryRepositories: (input: unknown) => list(input),
  checkImageRegistryNow: () => check(),
}))
vi.mock("@/components/ui/toast", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }))

import { ApiError } from "@/api/client"
import { ImageRegistryCard } from "./ImageRegistryCard"

// A required field carries an aria-hidden star inside its label.
const starred = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\*?$`)
const account = () => screen.getByLabelText(starred("Обліковий запис"))
const pushToken = () => screen.getByLabelText(starred("Токен для запису"))
const pullToken = () => screen.getByLabelText("Токен лише для читання")
const checkLines = () => within(screen.getByRole("group", { name: "Перевірка токенів" }))

const never: RegistryCheck = { State: "", CheckedAt: null, Reason: "", AttemptedAt: null, Failure: "" }
const empty: ImageRegistrySettings = {
  Configured: false, Provider: "", Account: "", Repository: "", PushTokenSet: false, PullTokenSet: false, SecretsKeyMissing: false, UpdatedAt: null,
  PushCheck: never, PullCheck: never,
}
const saved: ImageRegistrySettings = { ...empty, Configured: true, Provider: "ghcr", Account: "icebox", Repository: "icebox/images", PushTokenSet: true, UpdatedAt: "2026-10-17T10:00:00Z" }

function renderCard(view: ImageRegistrySettings, canWrite = true, onChange = vi.fn()) {
  render(<ImageRegistryCard settings={view} canWrite={canWrite} onChange={onChange} />)
  return onChange
}

describe("ImageRegistryCard", () => {
  beforeEach(() => { save.mockReset(); clear.mockReset(); list.mockReset(); check.mockReset() })

  it("never pre-fills a token and shows the saved placeholder", () => {
    renderCard({ ...saved, PullTokenSet: true })
    const push = pushToken() as HTMLInputElement
    expect(push.value).toBe("")
    expect(push.placeholder).toBe("збережено")
    expect((pullToken() as HTMLInputElement).placeholder).toBe("збережено")
  })

  it("warns that the push token pulls when no pull token is saved", () => {
    const { unmount } = render(<ImageRegistryCard settings={saved} canWrite onChange={vi.fn()} />)
    expect(screen.getByText(/стенди беруть образи токеном для запису/)).toBeTruthy()
    unmount()
    render(<ImageRegistryCard settings={{ ...saved, PullTokenSet: true }} canWrite onChange={vi.fn()} />)
    expect(screen.queryByText(/стенди беруть образи токеном для запису/)).toBeNull()
  })

  it("keeps password managers off the account and the tokens", () => {
    renderCard(saved)
    for (const field of [account(), pushToken(), pullToken()]) {
      expect(field).toHaveAttribute("autocomplete", "off")
      expect(field).toHaveAttribute("data-1p-ignore")
      expect(field).toHaveAttribute("data-lpignore", "true")
    }
  })

  it("has no show button on the write-only tokens", () => {
    renderCard(saved)
    expect(screen.queryByRole("button", { name: "Показати" })).toBeNull()
  })

  it("keeps the repository dropdown disabled until the repositories are listed", async () => {
    renderCard(empty)
    fireEvent.change(account(), { target: { value: "icebox" } })
    fireEvent.change(pushToken(), { target: { value: "tok" } })
    const dropdown = screen.getByRole("button", { name: "Репозиторій" })
    expect(dropdown).toBeDisabled()
    list.mockResolvedValue(["icebox/a", "icebox/b"])
    fireEvent.click(screen.getByRole("button", { name: "Показати репозиторії" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Репозиторій" })).toBeEnabled())
    expect(list).toHaveBeenCalledWith({ Provider: "dockerhub", Account: "icebox", Token: "tok" })
  })

  it("sends empty tokens when nothing was typed", async () => {
    const onChange = renderCard({ ...saved, PullTokenSet: true })
    expect(screen.getByRole("button", { name: "Зберегти" })).toBeDisabled()
    fireEvent.click(screen.getByLabelText("Прибрати токен для читання"))
    save.mockResolvedValue(saved)
    fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ Provider: "ghcr", Account: "icebox", Repository: "icebox/images", PushToken: "", PullToken: "", ClearPullToken: true }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(saved))
  })

  it("shows the translated registry failure reason inline", async () => {
    renderCard(saved)
    fireEvent.change(pushToken(), { target: { value: "bad" } })
    const body = { Status: { Code: 72802, Context: { reason: "unauthorized", token: "push" } } }
    save.mockRejectedValue(new ApiError(409, body, "x", undefined, 72802))
    fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
    expect(await screen.findByText(/Реєстр відхилив токен або обліковий запис/)).toBeTruthy()
  })

  it("requires confirmation before disconnecting", async () => {
    const onChange = renderCard(saved)
    fireEvent.click(screen.getByRole("button", { name: "Відʼєднати реєстр" }))
    expect(clear).not.toHaveBeenCalled()
    clear.mockResolvedValue(empty)
    fireEvent.click(await screen.findByRole("button", { name: "Відʼєднати" }))
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(empty))
  })

  it("warns when the secrets key is missing", () => {
    renderCard({ ...empty, SecretsKeyMissing: true })
    expect(screen.getByText(/Ключ шифрування секретів платформи/)).toBeTruthy()
  })

  it("is read-only without the write permission", () => {
    renderCard(saved, false)
    expect(account()).toBeDisabled()
    expect(screen.queryByRole("button", { name: "Зберегти" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Відʼєднати реєстр" })).toBeNull()
  })

  it("drops the clear-pull flag when the account changes", async () => {
    renderCard({ ...saved, PullTokenSet: true })
    fireEvent.click(screen.getByLabelText("Прибрати токен для читання"))
    fireEvent.change(account(), { target: { value: "other" } })
    expect(pullToken()).toBeEnabled()
    fireEvent.change(pushToken(), { target: { value: "tok" } })
    list.mockResolvedValue(["other/a"])
    fireEvent.click(screen.getByRole("button", { name: "Показати репозиторії" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Репозиторій" })).toBeEnabled())
    fireEvent.keyDown(screen.getByRole("button", { name: "Репозиторій" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "other/a" }))
    save.mockResolvedValue(saved)
    fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ ClearPullToken: false })))
  })

  it("saves with a typed push token when the same account has none stored", async () => {
    renderCard({ ...saved, PushTokenSet: false })
    expect(screen.getByRole("button", { name: "Зберегти" })).toBeDisabled()
    fireEvent.change(pushToken(), { target: { value: "tok" } })
    expect(screen.getByRole("button", { name: "Зберегти" })).toBeEnabled()
  })

  it("ignores a repository list that arrives after the account changed", async () => {
    renderCard(empty)
    fireEvent.change(account(), { target: { value: "first" } })
    let resolve!: (v: string[]) => void
    list.mockReturnValue(new Promise<string[]>((r) => { resolve = r }))
    fireEvent.click(screen.getByRole("button", { name: "Показати репозиторії" }))
    fireEvent.change(account(), { target: { value: "second" } })
    resolve(["first/a"])
    await waitFor(() => expect(screen.getByRole("button", { name: "Показати репозиторії" })).toBeEnabled())
    expect(screen.getByRole("button", { name: "Репозиторій" })).toBeDisabled()
  })

  it("shows an empty repository list as information, not an error", async () => {
    renderCard(empty)
    fireEvent.change(account(), { target: { value: "icebox" } })
    list.mockResolvedValue([])
    fireEvent.click(screen.getByRole("button", { name: "Показати репозиторії" }))
    const note = await screen.findByText("Токен не бачить жодного репозиторію.")
    expect(note.closest("[role=alert]")?.className ?? "").not.toMatch(/destructive/)
    expect(note.closest("[role=alert]")).not.toBeNull()
  })

  it("disables Save while the secrets key is missing", () => {
    renderCard({ ...saved, SecretsKeyMissing: true })
    fireEvent.change(pushToken(), { target: { value: "tok" } })
    expect(screen.getByRole("button", { name: "Зберегти" })).toBeDisabled()
  })

  describe("Google Artifact Registry", () => {
    const key = (name: string) => JSON.stringify({ type: "service_account", client_email: `${name}@acme-project.example`, private_key: name })
    const google: ImageRegistrySettings = {
      ...saved, Provider: "google", Account: "_json_key", Repository: "europe-west1-docker.pkg.dev/acme-project/modules/platform", PullTokenSet: true,
    }
    const host = () => screen.getByLabelText(starred("Адреса реєстру"))
    const path = () => screen.getByLabelText(starred("Репозиторій"))
    const pushKey = () => screen.getByLabelText(starred("Ключ для запису"))
    const saveButton = () => screen.getByRole("button", { name: "Зберегти" })
    async function choose(provider: string) {
      fireEvent.keyDown(screen.getByRole("button", { name: "Постачальник" }), { key: "ArrowDown" })
      fireEvent.click(await screen.findByRole("menuitemradio", { name: provider }))
    }

    it("takes a typed address and repository and saves them as one, with the keys", async () => {
      renderCard(empty)
      fireEvent.change(pushToken(), { target: { value: "a docker hub token" } })
      await choose("Google Artifact Registry")
      expect(screen.queryByLabelText(starred("Обліковий запис"))).toBeNull()
      expect(screen.queryByRole("button", { name: "Показати репозиторії" })).toBeNull()
      expect((pushKey() as HTMLInputElement).value).toBe("")
      fireEvent.change(host(), { target: { value: " europe-west1-docker.pkg.dev " } })
      fireEvent.change(path(), { target: { value: "acme-project/modules/platform" } })
      expect(saveButton()).toBeDisabled()
      fireEvent.change(pushKey(), { target: { value: key("writer") } })
      fireEvent.change(screen.getByLabelText("Ключ лише для читання"), { target: { value: key("reader") } })
      save.mockResolvedValue(google)
      fireEvent.click(saveButton())
      await waitFor(() => expect(save).toHaveBeenCalledWith({
        Provider: "google", Account: "_json_key", Repository: google.Repository, PushToken: key("writer"), PullToken: key("reader"), ClearPullToken: false,
      }))
      await waitFor(() => expect((pushKey() as HTMLInputElement).value).toBe(""))
    })

    it("shows the saved address and repository, never a key", () => {
      renderCard(google)
      expect((host() as HTMLInputElement).value).toBe("europe-west1-docker.pkg.dev")
      expect((path() as HTMLInputElement).value).toBe("acme-project/modules/platform")
      expect((pushKey() as HTMLInputElement).value).toBe("")
      expect((pushKey() as HTMLInputElement).placeholder).toBe("збережено")
      expect(saveButton()).toBeDisabled()
    })

    it.each([
      ["another host", host, "registry.example.com", /Введіть адресу на зразок/],
      ["a host that only starts right", host, "europe-west1-docker.pkg.dev.example.com", /Введіть адресу на зразок/],
      ["a path without the image", path, "acme-project/modules", /Введіть проєкт, репозиторій і назву образу/],
      ["a key that is not one", pushKey, "SECRET-VALUE", /Це не JSON-ключ/],
    ])("names %s beside its field once it is left", (_, field, value, message) => {
      renderCard(google)
      fireEvent.change(field(), { target: { value } })
      expect(screen.queryByText(message)).toBeNull()
      expect(saveButton()).toBeDisabled()
      fireEvent.blur(field())
      expect(field()).toHaveAttribute("aria-invalid", "true")
      expect(field()).toHaveAccessibleDescription(message)
    })

    it("puts the server's refusal of a key beside that key", async () => {
      renderCard(google)
      fireEvent.change(pushKey(), { target: { value: key("writer") } })
      save.mockRejectedValue(new ApiError(400, { Status: { Code: 22834, Context: { token: "push" } } }, "x", undefined, 22834))
      fireEvent.click(saveButton())
      await waitFor(() => expect(pushKey()).toHaveAccessibleDescription(/Це не JSON-ключ/))
      fireEvent.change(pushKey(), { target: { value: key("other") } })
      expect(pushKey()).not.toHaveAttribute("aria-invalid")
    })

    it("puts the saved address back on cancel", () => {
      renderCard(google)
      fireEvent.change(host(), { target: { value: "us-docker.pkg.dev" } })
      fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
      expect((host() as HTMLInputElement).value).toBe("europe-west1-docker.pkg.dev")
    })
  })

  describe("Amazon ECR", () => {
    const amazon: ImageRegistrySettings = {
      ...saved, Provider: "amazon", Account: "AWS", Repository: "123456789012.dkr.ecr.eu-west-1.amazonaws.com/modules/platform", PullTokenSet: true,
    }
    const id = "AKIAEXAMPLEWRITER000", secret = "secret/of/the+writer"
    const field = (name: string) => screen.getByLabelText(starred(name))
    const pushID = () => field("Ключ для запису: Access key ID")
    const pushSecret = () => field("Ключ для запису: Secret access key")
    const saveButton = () => screen.getByRole("button", { name: "Зберегти" })

    it("joins the two halves of each key and the typed address", async () => {
      renderCard(empty)
      fireEvent.keyDown(screen.getByRole("button", { name: "Постачальник" }), { key: "ArrowDown" })
      fireEvent.click(await screen.findByRole("menuitemradio", { name: "Amazon ECR" }))
      expect(screen.queryByLabelText(starred("Обліковий запис"))).toBeNull()
      expect(screen.getByText("Стенди, що працюють довше 12 годин, не зможуть перезапустити пристрій.")).toBeTruthy()
      fireEvent.change(field("Адреса реєстру"), { target: { value: "123456789012.dkr.ecr.eu-west-1.amazonaws.com" } })
      fireEvent.change(field("Репозиторій"), { target: { value: "modules/platform" } })
      fireEvent.change(pushID(), { target: { value: ` ${id}` } })
      expect(saveButton()).toBeDisabled()
      fireEvent.change(pushSecret(), { target: { value: `${secret} ` } })
      expect(saveButton()).toBeEnabled()
      fireEvent.change(field("Ключ лише для читання: Access key ID"), { target: { value: "AKIAEXAMPLEREADER000" } })
      expect(saveButton()).toBeDisabled()
      fireEvent.change(field("Ключ лише для читання: Secret access key"), { target: { value: secret } })
      save.mockResolvedValue(amazon)
      fireEvent.click(saveButton())
      await waitFor(() => expect(save).toHaveBeenCalledWith({
        Provider: "amazon", Account: "AWS", Repository: amazon.Repository, PushToken: `${id}:${secret}`, PullToken: `AKIAEXAMPLEREADER000:${secret}`, ClearPullToken: false,
      }))
      await waitFor(() => expect((pushID() as HTMLInputElement).value).toBe(""))
      expect((pushSecret() as HTMLInputElement).value).toBe("")
    })

    it.each([
      ["a host of China", "Адреса реєстру", "123456789012.dkr.ecr.cn-north-1.amazonaws.com.cn", /Введіть адресу на зразок/],
      ["a host that only starts right", "Адреса реєстру", "123456789012.dkr.ecr.eu-west-1.amazonaws.com.example.com", /Введіть адресу на зразок/],
      ["a repository in capitals", "Репозиторій", "Modules", /Введіть назву репозиторію/],
      ["a temporary key", "Ключ для запису: Access key ID", "ASIAEXAMPLEWRITER000", /починається з AKIA/],
      ["a secret that is not one", "Ключ для запису: Secret access key", "short", /Введіть секретний ключ доступу/],
    ])("names %s beside its field once it is left", (_, name, value, message) => {
      renderCard(amazon)
      fireEvent.change(field(name), { target: { value } })
      expect(screen.queryByText(message)).toBeNull()
      expect(saveButton()).toBeDisabled()
      fireEvent.blur(field(name))
      expect(field(name)).toHaveAccessibleDescription(message)
    })

    it("puts the server's refusal of a key beside its ID", async () => {
      renderCard(amazon)
      fireEvent.change(pushID(), { target: { value: id } })
      fireEvent.change(pushSecret(), { target: { value: secret } })
      save.mockRejectedValue(new ApiError(400, { Status: { Code: 22835, Context: { token: "push" } } }, "x", undefined, 22835))
      fireEvent.click(saveButton())
      await waitFor(() => expect(pushID()).toHaveAccessibleDescription(/починається з AKIA/))
      expect(pushSecret()).not.toHaveAttribute("aria-invalid")
    })
  })

  describe("credential check", () => {
    const ok: RegistryCheck = { State: "ok", CheckedAt: "2026-10-18T09:00:00Z", Reason: "", AttemptedAt: "2026-10-18T09:00:00Z", Failure: "" }
    const broken: RegistryCheck = { State: "broken", CheckedAt: "2026-10-18T09:00:00Z", Reason: "unauthorized", AttemptedAt: "2026-10-18T09:00:00Z", Failure: "" }

    it("shows nothing before the registry is configured", () => {
      renderCard(empty)
      expect(screen.queryByRole("button", { name: "Перевірити зараз" })).toBeNull()
    })

    it("reads works / does not work with the reason, per token", () => {
      renderCard({ ...saved, PullTokenSet: true, PushCheck: ok, PullCheck: broken })
      expect(screen.getByText(/Перевірено: .+ — працює/)).toBeTruthy()
      expect(screen.getByText(/Перевірено: .+ — не працює: реєстр відхилив токен/)).toBeTruthy()
      expect(checkLines().getByText("Токен для запису").closest("[data-state]")?.getAttribute("data-state")).toBe("ok")
      expect(checkLines().getByText("Токен для читання").closest("[data-state]")?.getAttribute("data-state")).toBe("broken")
    })

    it("names a missing repository as the reason", () => {
      renderCard({ ...saved, PushCheck: { ...broken, Reason: "not_found" } })
      expect(screen.getByText(/не працює: репозиторій не знайдено/)).toBeTruthy()
    })

    it("says so when never checked and hides the pull line without a pull token", () => {
      renderCard(saved)
      expect(screen.getByText(/ще не перевірено/)).toBeTruthy()
      expect(checkLines().queryByText("Токен для читання")).toBeNull()
    })

    it("tells a failed attempt will be retried while keeping the previous state", () => {
      renderCard({ ...saved, PushCheck: { ...ok, AttemptedAt: "2026-10-18T15:00:00Z", Failure: "unreachable" } })
      expect(screen.getByText(/працює/)).toBeTruthy()
      expect(screen.getByText(/Остання спроба .+ не вдалася \(реєстр не відповідає\), її буде повторено/)).toBeTruthy()
    })

    it("checks now, busies only its own button and hands the result up", async () => {
      const onChange = renderCard({ ...saved, PushCheck: ok })
      fireEvent.change(account(), { target: { value: "typed" } })
      let resolve!: (v: ImageRegistrySettings) => void
      check.mockReturnValue(new Promise<ImageRegistrySettings>((r) => { resolve = r }))
      fireEvent.click(screen.getByRole("button", { name: "Перевірити зараз" }))
      // the busy button also carries the crest loader's label
      expect(screen.getByRole("button", { name: "Перевіряємо…" })).toBeDisabled()
      expect(account()).toBeEnabled()
      expect(pushToken()).toBeEnabled()
      const next = { ...saved, PushCheck: broken }
      resolve(next)
      await waitFor(() => expect(onChange).toHaveBeenCalledWith(next))
      await waitFor(() => expect(screen.getByRole("button", { name: "Перевірити зараз" })).toBeEnabled())
      expect((account() as HTMLInputElement).value).toBe("typed")
    })

    it("shows a failed check call inline", async () => {
      renderCard(saved)
      const body = { Status: { Code: 72801, Context: { reason: "unreachable", token: "" } } }
      check.mockRejectedValue(new ApiError(409, body, "x", undefined, 72801))
      fireEvent.click(screen.getByRole("button", { name: "Перевірити зараз" }))
      expect(await screen.findByText("Реєстр образів не відповідає.")).toBeTruthy()
    })

    it("is not offered without the write permission, but the result is shown", () => {
      renderCard({ ...saved, PushCheck: ok }, false)
      expect(screen.queryByRole("button", { name: "Перевірити зараз" })).toBeNull()
      expect(screen.getByText(/працює/)).toBeTruthy()
    })
  })
})
