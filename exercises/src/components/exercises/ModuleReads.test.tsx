import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { FormProvider, useForm } from "react-hook-form"
import { getFlagPolicy } from "@/api/exercises/flagPolicy"
import { AnswerValues } from "./editor/tasks/AnswerValues"
import { ModuleReadsContext } from "./ModuleReadsContext"

vi.mock("@/api/exercises/flagPolicy", () => ({ getFlagPolicy: vi.fn().mockResolvedValue({ WarningBits: 20 }) }))

function Values({ flagPolicy }: { flagPolicy: boolean }) {
  const form = useForm({ defaultValues: { Variants: [{ Tasks: [{ Check: { Answer: { Values: ["ICE{a}"] } } }] }] } })
  return <ModuleReadsContext.Provider value={{ flagPolicy, variantStats: true, standContent: true }}>
    <FormProvider {...form}><AnswerValues variantIndex={0} taskIndex={0} type="flag" disabled linked={false} /></FormProvider>
  </ModuleReadsContext.Provider>
}

describe("the flag policy", () => {
  it.each([true, false])("is asked for only by who edits the module (%s)", async (flagPolicy) => {
    vi.mocked(getFlagPolicy).mockClear()
    render(<Values flagPolicy={flagPolicy} />)
    await screen.findByDisplayValue("ICE{a}")
    expect(vi.mocked(getFlagPolicy).mock.calls.length > 0).toBe(flagPolicy)
  })
})
