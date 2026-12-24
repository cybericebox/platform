import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { BroadcastCompose } from "./BroadcastCompose"

const api = vi.hoisted(() => ({ count: vi.fn(), send: vi.fn(), push: vi.fn(), emails: vi.fn(), inApps: vi.fn(), saved: vi.fn(), createTemplate: vi.fn() }))
vi.mock("@/api/notifications/broadcastTemplates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/notifications/broadcastTemplates")>()),
  listBroadcastTemplates: api.saved, createBroadcastTemplate: api.createTemplate,
}))
vi.mock("@/api/notifications/broadcasts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/notifications/broadcasts")>()),
  broadcastAudienceCount: api.count, sendBroadcast: api.send,
}))
vi.mock("@/api/notifications/emailTemplates", () => ({ latestEmailTemplates: api.emails }))
vi.mock("@/api/notifications/inAppTemplates", () => ({ latestInAppTemplates: api.inApps }))
// The roles offered by the recipients filter.
vi.mock("@/lib/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access")>()),
  useAccess: () => ({ status: "ready", roles: [{ Key: "admin", Name: "Адміністратор", Kind: "platform" }], held: new Set(), has: () => false }),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }))
// The editors and previews are covered by their own tests; here they are plain stand-ins.
vi.mock("@/components/notifications/editor/VariableRichText", () => ({
  VariableRichText: ({ value, onChange, placeholder, error }: { value: string; onChange: (v: string) => void; placeholder?: string; error?: string }) => <><input aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />{error && <p>{error}</p>}</>,
}))
vi.mock("@/components/notifications/editor/BlockEditor", () => ({
  BlockEditor: ({ onChange, hiddenBlockTypes }: { onChange: (b: unknown[]) => void; hiddenBlockTypes?: string[] }) => <button type="button" data-hidden={(hiddenBlockTypes ?? []).join(",")} onClick={() => onChange([{ type: "rich_text", content: {} }])}>add-block</button>,
}))
vi.mock("@/components/notifications/editor/InAppBodyEditor", () => ({ InAppBodyEditor: () => null }))
vi.mock("@/components/notifications/editor/EmailPreview", () => ({ EmailPreview: ({ notificationType, subject, body }: { notificationType: string; subject?: string; body?: unknown }) => <div data-testid="email-preview" data-subject={subject} data-body={JSON.stringify(body)}>{notificationType}</div> }))
vi.mock("@/components/notifications/editor/InAppPreview", () => ({ InAppPreview: () => <div data-testid="inapp-preview" /> }))
vi.mock("./UserPicker", () => ({ UserPicker: () => null }))

const wait = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 500)) })

describe("broadcast compose", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset())
    api.count.mockResolvedValue({ Count: 3 })
    api.send.mockResolvedValue({ ID: "bc1" })
    api.saved.mockResolvedValue([])
    api.emails.mockResolvedValue([
      { NotificationType: "participant.event.finished", Draft: null, Unpublished: null, Published: { Subject: "Привіт, {{.user_name}} {{.team_name}}", Preheader: "", Body: [{ type: "rich_text", content: "Про {{event_name}} і {{team_name}}" }] } },
      { NotificationType: "draft.only", Published: null, Draft: { Subject: "x", Preheader: "", Body: [] }, Unpublished: null },
    ])
    api.inApps.mockResolvedValue([
      { NotificationType: "participant.event.finished", Draft: null, Unpublished: null, Published: { Title: "Кінець", Body: "Дякуємо, {{user_name}}", Link: "" } },
    ])
  })

  // The wizard: the channels and the template, a step for each channel, then the recipients.
  const next = () => fireEvent.click(screen.getByRole("button", { name: "Далі" }))
  const step = (name: RegExp) => fireEvent.click(within(screen.getByRole("list", { name: "Кроки" })).getByRole("button", { name }))
  const emailOnly = () => fireEvent.click(screen.getByRole("checkbox", { name: "У застосунку" }))
  const inAppOnly = () => fireEvent.click(screen.getByRole("checkbox", { name: "Електронна пошта" }))
  const submit = () => fireEvent.click(screen.getByRole("button", { name: "Надіслати" }))

  /** An email alone, filled in, left on the step of the recipients. */
  async function fillEmail() {
    emailOnly()
    next()
    fireEvent.change(screen.getByLabelText("Тема"), { target: { value: "Привіт" } })
    fireEvent.click(screen.getByRole("button", { name: "add-block" }))
    next()
    await wait()
  }

  it("previews each channel on its own step, the email as the broadcast type without the image block", async () => {
    render(<BroadcastCompose />)
    next()
    expect(screen.getByTestId("email-preview")).toHaveTextContent("broadcast")
    expect(screen.queryByTestId("inapp-preview")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "add-block" })).toHaveAttribute("data-hidden", "image")
    fireEvent.change(screen.getByLabelText("Тема"), { target: { value: "Привіт" } })
    fireEvent.click(screen.getByRole("button", { name: "add-block" }))
    next()
    expect(screen.getByTestId("inapp-preview")).toBeInTheDocument()
    expect(screen.queryByTestId("email-preview")).not.toBeInTheDocument()
    await wait()
  })

  it("fetches and shows the audience count before sending", async () => {
    render(<BroadcastCompose />)
    await fillEmail()
    expect(await screen.findByText("Отримувачів: 3")).toBeInTheDocument()
    expect(api.count).toHaveBeenCalledWith({ Kind: "all" }, expect.anything())
  })

  it("opens without «required» errors and shows one only after a field was edited empty", async () => {
    render(<BroadcastCompose />)
    expect(screen.queryByText("Оберіть хоча б один канал.")).not.toBeInTheDocument()
    next()
    expect(screen.queryByText("Заповніть це поле.")).not.toBeInTheDocument()
    const subject = screen.getByLabelText("Тема")
    fireEvent.change(subject, { target: { value: "x" } })
    fireEvent.change(subject, { target: { value: "" } })
    expect(await screen.findByText("Заповніть це поле.")).toBeInTheDocument()
  })

  it("does not go past a step until it is filled, so nothing can be sent", async () => {
    render(<BroadcastCompose />)
    next()
    next()
    expect(screen.getByLabelText("Тема")).toBeInTheDocument()
    expect(screen.getAllByText("Заповніть це поле.").length).toBeGreaterThan(0)
    step(/Отримувачі/)
    expect(screen.queryByRole("button", { name: "Надіслати" })).not.toBeInTheDocument()
    expect(api.send).not.toHaveBeenCalled()
    await wait()
  })

  it("confirms with the count, then sends the payload and opens the details", async () => {
    render(<BroadcastCompose />)
    await fillEmail()
    await screen.findByText("Отримувачів: 3")
    submit()
    const confirm = await screen.findByRole("dialog", { name: "Надіслати 3 отримувачам?" })
    expect(within(confirm).getByRole("button", { name: "Скасувати" })).toHaveFocus()
    expect(api.send).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole("button", { name: "Надіслати" }))
    await waitFor(() => expect(api.send).toHaveBeenCalledWith(expect.objectContaining({
      Channels: ["email"], Subject: "Привіт", EmailBody: [{ type: "rich_text", content: {} }],
      InAppTitle: "", InAppBody: "", Audience: { Kind: "all" },
    })))
    await waitFor(() => expect(api.push).toHaveBeenCalledWith("/notifications/broadcasts/detail?id=bc1"))
  })

  it("shows a send error inline and stays on the page", async () => {
    api.send.mockRejectedValue(new Error("boom"))
    render(<BroadcastCompose />)
    await fillEmail()
    await screen.findByText("Отримувачів: 3")
    submit()
    const confirm = await screen.findByRole("dialog", { name: "Надіслати 3 отримувачам?" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Надіслати" }))
    expect(await within(confirm).findByRole("alert")).toBeInTheDocument()
    expect(api.push).not.toHaveBeenCalled()
  })

  it("asks for a filter and does not request a count until one is chosen", async () => {
    render(<BroadcastCompose />)
    await fillEmail()
    await screen.findByText("Отримувачів: 3")
    api.count.mockClear()
    fireEvent.click(screen.getByRole("radio", { name: "За фільтрами" }))
    expect(await screen.findByText("Оберіть отримувачів, щоб побачити їх кількість.")).toBeInTheDocument()
    await wait()
    expect(api.count).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Фільтр" }))
    fireEvent.click(await screen.findByRole("button", { name: /^Роль/ }))
    fireEvent.click(await screen.findByRole("checkbox", { name: /^Адміністратор/ }))
    await waitFor(() => expect(api.count).toHaveBeenCalledWith({ Kind: "filter", EventIDs: [], Roles: ["admin"], GroupIDs: [], ActiveDays: 0 }, expect.anything()))
  })

  describe("start from a template", () => {
    const signal = () => screen.findByRole("region", { name: "Шаблони за подіями" })
    const pick = async () => { fireEvent.click(within(await signal()).getByRole("radio")) }

    it("lists only published templates, one entry per notification type", async () => {
      render(<BroadcastCompose />)
      expect(within(await signal()).getAllByRole("radio")).toHaveLength(1)
      await wait()
    })

    it("prefills the email subject, blocks and the in-app fields without a confirmation on an empty composer", async () => {
      render(<BroadcastCompose />)
      await pick()
      expect(screen.queryByRole("dialog", { name: /Замінити/ })).not.toBeInTheDocument()
      next()
      expect(screen.getByLabelText("Тема")).toHaveValue("Привіт, {{.user_name}} {{.team_name}}")
      expect(screen.getByTestId("email-preview").getAttribute("data-body")).toContain("Про {{event_name}} і ")
      next()
      expect(screen.getByLabelText("Заголовок")).toHaveValue("Кінець")
      await wait()
    })

    it("warns about a variable a broadcast cannot fill and previews it empty", async () => {
      render(<BroadcastCompose />)
      await pick()
      next()
      expect(screen.getByText("Змінні team_name недоступні в розсилці — їхні значення будуть порожніми.")).toBeInTheDocument()
      expect(screen.queryByText(/Змінна user_name недоступна/)).not.toBeInTheDocument()
      const preview = screen.getByTestId("email-preview")
      expect(preview.getAttribute("data-subject")).toBe("Привіт, {{.user_name}} ")
      expect(preview.getAttribute("data-body")).not.toContain("team_name")
      await wait()
    })

    it("groups all unavailable names into one warning", async () => {
      api.emails.mockResolvedValueOnce([{ NotificationType: "team.invite", Published: { Subject: "{{.team_name}} {{.invite_url}}", Preheader: "", Body: [{ type: "rich_text", content: "{{team_url}} {{team_name}}" }] } }])
      api.inApps.mockResolvedValueOnce([])
      render(<BroadcastCompose />)
      emailOnly()
      await pick()
      next()
      const warning = screen.getByRole("alert")
      expect(warning).toHaveTextContent("team_name, invite_url, team_url")
      expect(warning.querySelectorAll("li")).toHaveLength(0)
      await wait()
    })

    it("includes unavailable Lexical variable nodes in the single warning", async () => {
      api.emails.mockResolvedValueOnce([{ NotificationType: "team.invite", Published: { Subject: "{{.team_name}}", Preheader: "", Body: [{ type: "rich_text", content: { root: { children: [{ type: "paragraph", children: [{ type: "variable", varName: "ghost" }] }] } } }] } }])
      api.inApps.mockResolvedValueOnce([])
      render(<BroadcastCompose />)
      emailOnly()
      await pick()
      next()
      expect(screen.getByRole("alert")).toHaveTextContent("team_name, ghost")
      await wait()
    })

    it("asks before replacing existing content, and keeps it on cancel", async () => {
      render(<BroadcastCompose />)
      next()
      fireEvent.change(screen.getByLabelText("Тема"), { target: { value: "Моя тема" } })
      step(/Канал і шаблон/)
      await pick()
      fireEvent.click(await screen.findByRole("button", { name: "Скасувати" }))
      await waitFor(() => expect(screen.queryByRole("button", { name: "Замінити" })).not.toBeInTheDocument())
      next()
      expect(screen.getByLabelText("Тема")).toHaveValue("Моя тема")
      step(/Канал і шаблон/)
      await pick()
      fireEvent.click(await screen.findByRole("button", { name: "Замінити" }))
      next()
      expect(screen.getByLabelText("Тема")).toHaveValue("Привіт, {{.user_name}} {{.team_name}}")
      await wait()
    })
  })

  describe("saved broadcast templates", () => {
    const savedTemplate = {
      ID: "tpl1", ScopeEventID: null, Name: "Технічні роботи", Channels: ["in_app"], Subject: "", Preheader: "", EmailBody: [], EmailStyling: {},
      InAppTitle: "Роботи о 22:00", InAppBody: "Платформа буде недоступна", InAppLink: "", UpdatedBy: null, UpdatedByName: "", CreatedAt: "2026-10-01T00:00:00Z", UpdatedAt: "2026-10-01T00:00:00Z",
    }

    it("lists the saved templates for the chosen channels and fills their texts, leaving the channels alone", async () => {
      api.saved.mockResolvedValue([savedTemplate])
      render(<BroadcastCompose />)
      await screen.findByRole("radio", { name: "Без шаблону" })
      // An in-app only template has no letter: it is not offered while an email is to be sent too.
      expect(screen.queryByRole("radio", { name: "Технічні роботи" })).not.toBeInTheDocument()
      inAppOnly()
      fireEvent.click(await screen.findByRole("radio", { name: "Технічні роботи" }))
      expect(screen.getByRole("checkbox", { name: "Електронна пошта" })).not.toBeChecked()
      expect(screen.getByRole("checkbox", { name: "У застосунку" })).toBeChecked()
      next()
      expect(screen.getByLabelText("Заголовок")).toHaveValue("Роботи о 22:00")
      expect(screen.queryByLabelText("Тема")).not.toBeInTheDocument()
      await wait()
    })

    it("saves the message as a template without the audience; a taken name stays beside the name field", async () => {
      const { ApiError } = await import("@/api/client")
      api.createTemplate.mockRejectedValueOnce(new ApiError(409, null, "taken", undefined, 70228)).mockResolvedValueOnce({ ...savedTemplate, ID: "tpl2" })
      render(<BroadcastCompose />)
      await fillEmail()
      fireEvent.click(screen.getByRole("button", { name: /Зберегти як шаблон/ }))
      const name = await screen.findByRole("textbox", { name: "Назва шаблону" })
      fireEvent.change(name, { target: { value: "Привітання" } })
      fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
      await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"))
      expect(document.getElementById(name.getAttribute("aria-describedby")!)).toHaveTextContent("Шаблон з такою назвою вже є. Оберіть іншу назву.")
      fireEvent.change(name, { target: { value: "Привітання 2" } })
      expect(name).not.toHaveAttribute("aria-invalid")
      fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
      await waitFor(() => expect(api.createTemplate).toHaveBeenCalledTimes(2))
      expect(api.createTemplate).toHaveBeenLastCalledWith({
        Name: "Привітання 2", Channels: ["email"], Subject: "Привіт", Preheader: "", EmailBody: [{ type: "rich_text", content: {} }], EmailStyling: {},
        InAppTitle: "", InAppBody: "", InAppLink: "",
      })
      expect(api.send).not.toHaveBeenCalled()
      await waitFor(() => expect(screen.queryByRole("textbox", { name: "Назва шаблону" })).not.toBeInTheDocument())
    })

    it("offers saving as a template only for a complete message", async () => {
      render(<BroadcastCompose />)
      expect(screen.queryByRole("button", { name: /Зберегти як шаблон/ })).not.toBeInTheDocument()
      await wait()
    })
  })
})
