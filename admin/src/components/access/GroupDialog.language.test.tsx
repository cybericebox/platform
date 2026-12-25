// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { switchLanguage } from "@/i18n/switchLanguage"
import { setLang } from "@/lib/language"
import { GroupDialog } from "./GroupDialog"

afterEach(() => { cleanup(); setLang("uk") })

it("a real form changes its labels on a language switch and keeps what was typed", async () => {
  render(<GroupDialog title="x" submitLabel="ok" busyLabel="busy" onClose={() => {}} onSubmit={async () => {}} />)
  const name = screen.getByRole("textbox", { name: "Назва" }) as HTMLInputElement
  fireEvent.change(name, { target: { value: "Red team" } })
  await act(() => switchLanguage("en"))
  expect(screen.getByRole("textbox", { name: "Name" })).toBe(name)
  expect(name.value).toBe("Red team")
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy()
})
