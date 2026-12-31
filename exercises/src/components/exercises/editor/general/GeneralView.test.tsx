import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"

vi.mock("../../ExerciseGeneralFields", () => ({ ExerciseGeneralFields: () => null }))
vi.mock("../../NarrativeFields", () => ({ CoverSection: () => null }))
vi.mock("../../statistics/useModuleStatistics", () => ({ useModuleStatistics: () => ({ data: null, failed: null, retry: vi.fn() }) }))
const shown = vi.hoisted(() => ({ viewing: true }))
vi.mock("../kit", async () => {
  const { useFormContext } = await import("react-hook-form")
  return { useEditor: () => ({ form: useFormContext(), page: { identityForm: useFormContext(), viewing: shown.viewing, exercise: null, solveCard: <p>the check</p>, usageEvents: [] }, disabled: true, showNotes: true, variantIndex: 0, variantCount: 1, goTo: vi.fn() }) }
})

import { GeneralView } from "./GeneralView"
import { emptyDraft } from "@/lib/exerciseSchemas"

function General() {
  const form = useForm({ defaultValues: emptyDraft() })
  return <FormProvider {...form}><GeneralView /></FormProvider>
}
const show = (viewing: boolean) => { shown.viewing = viewing; return render(<General />) }

const window1200 = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener: () => {}, removeEventListener: () => {} }))
const inFacts = () => Boolean(screen.getByText("the check").closest(".general-aside")) // getBy: it is there once
afterEach(() => vi.unstubAllGlobals())

describe("the check of a module on «General»", () => {
  it("stands under the machines in a wide window and with the facts in a narrow one", () => {
    window1200(true)
    const { unmount } = show(true)
    expect(inFacts()).toBe(false)
    unmount()
    window1200(false)
    show(true)
    expect(inFacts()).toBe(true)
  })

  it("stays with the facts while the module is edited", () => {
    window1200(true)
    show(false)
    expect(inFacts()).toBe(true)
  })
})
