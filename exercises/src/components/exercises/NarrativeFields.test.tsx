// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useEffect } from "react"
import { FormProvider, useForm, type UseFormReturn } from "react-hook-form"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/api/client", () => ({ apiGetBlob: vi.fn() }))
vi.mock("@/api/exercises/files", () => ({ uploadExerciseFile: vi.fn(), uploadExerciseAttachment: vi.fn() }))

import { apiGetBlob } from "@/api/client"
import { uploadExerciseAttachment, uploadExerciseFile } from "@/api/exercises/files"
import { emptyDraft, toSaveDraftInput, type DraftFormValues } from "@/lib/exerciseSchemas"
import { CoverSection, NarrativeFields } from "./NarrativeFields"

let form: UseFormReturn<DraftFormValues>
function Harness({ cover = "", readOnly = false, drawn }: { cover?: string; readOnly?: boolean; drawn?: { Objects: string[]; Seed: string } }) {
  const own = useForm<DraftFormValues>({ defaultValues: { ...emptyDraft(), Narrative: { Cover: cover, Story: null, Files: [] } } })
  useEffect(() => { form = own }, [own])
  return <FormProvider {...own}><><CoverSection draftForm={own} disabled={false} readOnly={readOnly} name="Трафік Пекіну" drawn={drawn} /><NarrativeFields draftForm={own} disabled={false} readOnly={readOnly} /></></FormProvider>
}
const pick = (type: string, size = 10) => fireEvent.change(screen.getByTestId("cover-input"), { target: { files: [Object.defineProperty(new File(["x"], "c", { type }), "size", { value: size })] } })

beforeEach(() => {
  vi.mocked(apiGetBlob).mockResolvedValue({ blob: new Blob(["x"]) } as never)
  URL.createObjectURL = vi.fn(() => "blob:cover")
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => { cleanup(); vi.resetAllMocks() })

describe("the module's cover and story", () => {
  it("uploads a picture, shows it, and saves its id", async () => {
    vi.mocked(uploadExerciseFile).mockResolvedValue({ FileID: "c1", Name: "c", Size: 10 })
    render(<Harness />)
    pick("image/gif")
    expect((await screen.findByRole("img", { name: "ed.a.general.cover.alt" })).getAttribute("src")).toBe("blob:cover")
    expect(toSaveDraftInput(form.getValues()).Narrative).toEqual({ CoverFileID: "c1", Story: null, Files: [] })
  })

  it("refuses another type and a big picture beside the field, without uploading", () => {
    render(<Harness />)
    pick("image/svg+xml")
    expect(screen.getByRole("alert").textContent).toContain("ed.a.general.cover.type")
    pick("image/png", 6 * 1024 * 1024)
    expect(screen.getByRole("alert").textContent).toContain("ed.a.general.cover.tooBig")
    expect(uploadExerciseFile).not.toHaveBeenCalled()
  })

  it("removes the cover only after a confirmation, and the save then clears it", async () => {
    render(<Harness cover="c1" />)
    fireEvent.click(screen.getByRole("button", { name: "ed.a.general.cover.remove" }))
    expect(form.getValues("Narrative.Cover")).toBe("c1")
    const buttons = await screen.findAllByRole("button", { name: "ed.a.general.cover.remove" })
    fireEvent.click(buttons[buttons.length - 1])
    await waitFor(() => expect(form.getValues("Narrative.Cover")).toBe(""))
    expect(toSaveDraftInput(form.getValues()).Narrative).toEqual({ CoverFileID: null, Story: null, Files: [] })
  })

  it("an empty document is no story", () => {
    const draft = { ...emptyDraft(), Narrative: { Cover: "", Files: [], Story: { root: { type: "root", children: [{ type: "paragraph", children: [] }] } } } }
    expect(toSaveDraftInput(draft).Narrative).toEqual({ CoverFileID: null, Story: null, Files: [] })
  })

  it("shows the drawn cover until a picture is uploaded", async () => {
    vi.mocked(uploadExerciseFile).mockResolvedValue({ FileID: "c1", Name: "c", Size: 10 })
    render(<Harness />)
    expect(screen.getByTestId("auto-cover").textContent).toContain("Трафік Пекіну")
    expect(screen.getByTestId("auto-cover").textContent).toContain("ed.a.general.cover.auto")
    pick("image/png")
    await screen.findByRole("img", { name: "ed.a.general.cover.alt" })
    expect(screen.queryByTestId("auto-cover")).toBeNull()
  })

  it("removing the own picture brings back the cover the backend chose", async () => {
    render(<Harness cover="c1" drawn={{ Objects: ["terminal", "key"], Seed: "a1" }} />)
    expect(screen.queryByTestId("auto-cover")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "ed.a.general.cover.remove" }))
    const buttons = await screen.findAllByRole("button", { name: "ed.a.general.cover.remove" })
    fireEvent.click(buttons[buttons.length - 1])
    const drawn = await screen.findByTestId("auto-cover")
    expect(drawn.querySelector('.ib-cover__art[data-size="large"]')?.querySelectorAll(".obj")).toHaveLength(2)
    expect(drawn.textContent).toContain("ed.a.general.cover.auto")
  })

  it("asks an author for a technology tag when the drawing has no topic, not a reader", () => {
    const { unmount } = render(<Harness drawn={{ Objects: [], Seed: "a1" }} />)
    expect(screen.getByTestId("auto-cover").textContent).toContain("ed.a.general.cover.noTopic")
    unmount()
    render(<Harness readOnly drawn={{ Objects: [], Seed: "a1" }} />)
    expect(screen.getByTestId("auto-cover").textContent).not.toContain("noTopic")
  })

  it("holds the files of the whole module and saves their names and ids", async () => {
    vi.mocked(uploadExerciseAttachment).mockResolvedValue({ FileID: "f1", Name: "map.pdf", Size: 10 })
    render(<Harness />)
    fireEvent.change(screen.getByTestId("attachment-file-input"), { target: { files: [new File(["x"], "map.pdf")] } })
    await waitFor(() => expect(toSaveDraftInput(form.getValues()).Narrative?.Files).toEqual([{ FileID: "f1", Name: "map.pdf" }]))
    expect(screen.getByTestId("attachment-row")).toBeTruthy()
  })

  it("reads without controls", () => {
    render(<Harness readOnly />)
    // The picture stands alone in the view: no caption.
    expect(screen.getByTestId("auto-cover")).toBeTruthy()
    expect(screen.queryByText("ed.a.general.cover.auto")).toBeNull()
    // With no story and no files the participant's part is left out.
    expect(screen.queryByRole("heading", { name: "ed.a.general.section.participant" })).toBeNull()
    expect(screen.queryByText("ed.a.general.story.label")).toBeNull()
    expect(screen.queryByText("ed.a.general.files.label")).toBeNull()
    expect(screen.queryByTestId("attachment-file-input")).toBeNull()
    expect(screen.queryByRole("button", { name: "ed.a.general.cover.replace" })).toBeNull()
  })
})
