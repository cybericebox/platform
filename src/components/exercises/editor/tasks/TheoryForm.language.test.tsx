import { afterEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"

vi.mock("@/api/exercises/flagPolicy", () => ({ getFlagPolicy: () => Promise.resolve({ WarningBits: 20, RandomBits: 64, RandomHexLength: 16 }) }))
vi.mock("@/api/me/draftKey", () => ({ fetchDraftKey: vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) }))

import { TasksView } from "."
import { flagTask, renderInEditor } from "./harness"
import { switchLanguage } from "@/i18n/switchLanguage"
import { t } from "@/i18n/t"
import { setLang } from "@/lib/language"
import { contentToForm } from "@/lib/editor/content"

afterEach(() => setLang("uk"))

describe("a language switch in the editor", () => {
  it("keeps the same text field of the theory, its unsaved inserts and what was typed", async () => {
    const theory = { ...flagTask("task_1", "Read"), Kind: "theory" as const, Content: [contentToForm({ Type: "embed", Url: "" }, 0)] }
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory] }] })
    // The editor takes its document a tick after it mounts.
    await act(async () => {})
    const editor = document.querySelector<HTMLElement>('[contenteditable="true"]')!
    const insert = screen.getByTestId("theory-insert")
    const link = screen.getByRole("textbox", { name: t("ed.b.block.link") }) as HTMLInputElement
    fireEvent.change(link, { target: { value: "https://youtu.be/dQw4w9WgXcQ" } })

    await act(() => switchLanguage("en"))

    expect(document.querySelector('[contenteditable="true"]')).toBe(editor)
    expect(screen.getByTestId("theory-insert")).toBe(insert)
    expect(screen.getByRole("textbox", { name: t("ed.b.block.link") })).toBe(link)
    expect(link.value).toBe("https://youtu.be/dQw4w9WgXcQ")
    expect(values().Variants[0].Tasks[0].Content.map((block) => block.Url)).toEqual(["https://youtu.be/dQw4w9WgXcQ"])
  })
})
