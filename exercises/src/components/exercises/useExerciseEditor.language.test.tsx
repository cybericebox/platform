import { afterEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { useLayoutEffect } from "react"

vi.mock("@/components/ui/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock("@/api/me/draftKey", () => ({ fetchDraftKey: vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) }))
vi.mock("@/api/exercises/catalog", () => ({ createExercise: vi.fn(), getExercise: vi.fn(), updateExercise: vi.fn(), updateExerciseKeepalive: vi.fn() }))

import { getExercise } from "@/api/exercises/catalog"
import { switchLanguage } from "@/i18n/switchLanguage"
import { setLang } from "@/lib/language"
import { useExerciseEditor, type ExerciseEditor } from "./useExerciseEditor"

let latest: ExerciseEditor
function Harness() {
  const editor = useExerciseEditor({ exerciseId: null, versionId: null, editable: true, canWrite: true, userId: "editor-1", onCreated: vi.fn(), onPendingRestored: vi.fn() })
  useLayoutEffect(() => { latest = editor })
  return <p>{editor.loadState === "ready" ? <span>ready</span> : null}{editor.identityForm.formState.errors.Name?.message}</p>
}

afterEach(() => setLang("uk"))

describe("a language switch in the editor's state", () => {
  it("keeps the unsaved values and makes the shown field errors again", async () => {
    render(<Harness />)
    await screen.findByText("ready")
    act(() => latest.identityForm.setValue("Name", "ab", { shouldDirty: true }))
    await act(async () => { await latest.identityForm.trigger("Name") })
    const before = latest.identityForm.formState.errors.Name?.message
    expect(before).toMatch(/\p{Script=Cyrillic}/u)

    await act(() => switchLanguage("en"))

    expect(latest.identityForm.getValues("Name")).toBe("ab")
    const after = latest.identityForm.formState.errors.Name?.message
    expect(after).toBeTruthy()
    expect(after).not.toMatch(/\p{Script=Cyrillic}/u)
    expect(getExercise).not.toHaveBeenCalled()
  })
})
