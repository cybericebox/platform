import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/api/exercises/catalog", () => ({ listExerciseTags: vi.fn().mockResolvedValue([]) }))

import { emptyDraft, type DraftFormValues, type IdentityFormValues } from "@/lib/exerciseSchemas"
import { ExerciseGeneralFields } from "./ExerciseGeneralFields"

const story = { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: "Once upon a time" }] }] } }
type Filled = { description?: string; tags?: string[]; note?: string; participant?: boolean }

function Harness({ disabled, showNotes, nameError, filled = { description: "About", tags: ["web"], note: "Day one" } }: { disabled: boolean; showNotes?: boolean; nameError?: string; filled?: Filled }) {
  const identityForm = useForm<IdentityFormValues>({ defaultValues: { Name: "Web 101", Description: filled.description ?? "", Tags: filled.tags ?? [] } })
  const draftForm = useForm<DraftFormValues>({ defaultValues: { ...emptyDraft(), AdminNote: filled.note ?? "", ...(filled.participant ? { Narrative: { Cover: "", Story: story, Files: [{ FileID: "f1", Name: "map.pdf" }] } } : {}) } })
  if (nameError && !identityForm.formState.errors.Name) identityForm.setError("Name", { type: "custom", message: nameError })
  return <FormProvider {...draftForm}><ExerciseGeneralFields identityForm={identityForm} draftForm={draftForm} disabled={disabled} showNotes={showNotes} /></FormProvider>
}

describe("ExerciseGeneralFields", () => {
  it("renders the general fields, every one with its own «?»", () => {
    render(<Harness disabled={false} />)
    expect(screen.getByDisplayValue("Web 101")).toBeEnabled()
    expect(screen.getByLabelText("ed.a.general.description.label").tagName).toBe("TEXTAREA")
    expect(screen.getByRole("textbox", { name: "ed.a.general.note.label" })).toHaveValue("Day one")
    expect(screen.getAllByRole("button", { name: "ui.help" })).toHaveLength(6)
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
  })

  it("attaches the required asterisk to the name label", () => {
    render(<Harness disabled={false} />)
    const label = document.querySelector('label[for="exercise-name"]')
    expect(label?.textContent).toContain("label*")
  })

  it("shows a name error beside its field and ties it with aria", () => {
    render(<Harness disabled={false} nameError="Too short" />)
    const name = screen.getByDisplayValue("Web 101")
    expect(name).toHaveAttribute("aria-invalid", "true")
    expect(name).toHaveAttribute("aria-describedby", "fe-Name-error")
    expect(screen.getByRole("alert")).toHaveTextContent("Too short")
  })

  it("reads natural selectable values without a duplicate Name or disabled form", () => {
    render(<Harness disabled />)
    // The name is read in the page header.
    expect(screen.queryByText("Web 101")).not.toBeInTheDocument()
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(screen.getByText("About")).toBeInTheDocument()
    expect(screen.getByText("Day one")).toBeInTheDocument()
    expect(screen.getByText("web")).toBeInTheDocument()
  })

  it("shows every read field in the same outlined box as its edit field, never as loose text", () => {
    render(<Harness disabled />)
    for (const text of ["About", "Day one", "web"]) expect(screen.getByText(text).closest("[data-read-field]")).toHaveClass("general-read-box")
    // Only what is filled in is there.
    expect(document.querySelectorAll("[data-read-field]")).toHaveLength(3)
  })

  it("leaves an empty field out in read mode", () => {
    render(<Harness disabled filled={{ tags: ["web"] }} />)
    expect(screen.getByText("web")).toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.description.label")).not.toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.note.label")).not.toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.description.empty")).not.toBeInTheDocument()
  })

  it("keeps one line when description, tags and notes are all empty", () => {
    render(<Harness disabled filled={{}} />)
    expect(screen.getByText("ed.a.general.description.empty")).toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.tags.label")).not.toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.note.label")).not.toBeInTheDocument()
    expect(document.querySelectorAll("[data-read-field]")).toHaveLength(1)
  })

  it.each([true, false])("exposes read sections to heading navigation (private notes=%s)", (showNotes) => {
    render(<Harness disabled showNotes={showNotes} filled={{ description: "About", tags: ["web"], note: "Day one", participant: true }} />)
    const titles = (level: number) => screen.getAllByRole("heading", { level }).map((heading) => heading.textContent)
    expect(titles(2)).toEqual(["ed.a.general.section.authors", "ed.a.general.section.participant"])
    // The administrator's note closes the authors' part.
    expect(titles(3)).toEqual(["ed.a.general.description.label", "ed.a.general.tags.label", ...(showNotes ? ["ed.a.general.note.label"] : []), "ed.a.general.story.label", "ed.a.general.files.label"])
    expect(screen.queryByRole("heading", { name: "ed.a.general.name.label" })).not.toBeInTheDocument()
  })

  it("keeps the ids other code focuses and the label associations", () => {
    render(<Harness disabled={false} />)
    expect(screen.getByLabelText(/ed\.a\.general\.name\.label/)).toHaveAttribute("id", "exercise-name")
    expect(screen.getByLabelText("ed.a.general.description.label")).toHaveAttribute("id", "exercise-description")
    expect(screen.getByLabelText("ed.a.general.tags.label")).toHaveAttribute("id", "exercise-tags")
    expect(screen.getByLabelText("ed.a.general.note.label")).toHaveAttribute("id", "draft-admin-note")
  })

  it("leaves out the internal notes for a reader without full access", () => {
    render(<Harness disabled showNotes={false} />)
    expect(screen.queryByRole("textbox", { name: "ed.a.general.note.label" })).not.toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.note.label")).not.toBeInTheDocument()
  })
})
