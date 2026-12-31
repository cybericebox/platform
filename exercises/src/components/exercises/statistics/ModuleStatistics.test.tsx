import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }))
vi.mock("@/api/exercises/stats", () => ({ getVariantStats: vi.fn(async () => [{ VersionID: "v1", Status: "published", Variants: [{ Number: 1, Issued: 6 }, { Number: 2, Issued: 2 }] }]) }))
vi.mock("@/api/exercises/statistics", () => ({ getModuleStatistics: vi.fn() }))
const goTo = vi.fn()
vi.mock("../editor/kit", async () => {
  const { useFormContext } = await import("react-hook-form")
  return { useEditor: () => ({ form: useFormContext(), variantIndex: 0, variantCount: 2, goTo }) }
})

import { ApiError } from "@/api/client"
import { getModuleStatistics, type ModuleStatistics as Statistics } from "@/api/exercises/statistics"
import { ModuleStatistics, ModuleUsage } from "./ModuleStatistics"
import { useModuleStatistics } from "./useModuleStatistics"

const task = (name: string, shown: boolean) => ({ Name: name, Shown: shown, Teams: 8, Solved: 6, Attempts: 20, Hinted: 2, MedianSolveSeconds: 360 })
const data: Statistics = {
  Events: 3, Teams: 8, SolvedAll: 2, SolvedAllOf: 8, LastUsedAt: "2026-12-01T10:00:00Z", OtherEvents: 2, Tasks: [task("One", true)],
  EventList: [1, 2, 3, 4, 5].map((n) => ({ ID: `e${n}`, Name: `Event ${n}`, StartAt: null })),
}

function Shown({ statistics }: { statistics: Statistics }) {
  const form = useForm({ defaultValues: { Variants: [{ Tasks: [{ Key: "k1", Name: "One", Kind: "practice", Difficulty: "easy", Check: { Kind: "answer", Answer: { Kind: "flag", Values: [] } } }] }] } })
  return <FormProvider {...form}><ModuleStatistics moduleId="m1" statistics={statistics} /><ModuleUsage statistics={statistics} /></FormProvider>
}

function Probe({ id }: { id: string | null }) {
  const read = useModuleStatistics(id)
  return <p>{read.data ? "data" : read.failed ? "failed" : "nothing"}</p>
}

beforeEach(() => vi.clearAllMocks())

describe("the figures of a module", () => {
  it("tells task by task, opens a task, and shows the rest of the events on demand", () => {
    render(<Shown statistics={data} />)
    expect(screen.getByText("6 · 75%")).toBeInTheDocument()
    expect(screen.getByText('exercises.stats.solvedAllOf {"solved":2,"teams":8}')).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "1. One" }))
    expect(goTo).toHaveBeenCalledWith({ tab: "tasks", variant: 0, task: 0 })
    expect(screen.queryByText("Event 5")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: 'exercises.grants.more {"count":2}' }))
    expect(screen.getByText("Event 5")).toBeInTheDocument()
  })

  it("says how many teams got each variant", async () => {
    render(<Shown statistics={data} />)
    expect(await screen.findByText("exercises.stats.variants")).toBeInTheDocument()
    expect(screen.getByText(/"count":6\}\s*·\s*75%/)).toBeInTheDocument()
  })

  it("lists the tasks with one line instead of figures while there is too little", () => {
    render(<Shown statistics={{ ...data, Tasks: [task("One", false)] }} />)
    expect(screen.getByText("exercises.stats.tooFew")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "1. One" })).toBeInTheDocument()
    expect(screen.queryByText("exercises.stats.attempts")).toBeNull()
  })

  it("shows nothing when the reader may not see them, and says a real failure", async () => {
    vi.mocked(getModuleStatistics).mockRejectedValueOnce(new ApiError(403, "no"))
    const first = render(<Probe id="m1" />)
    await waitFor(() => expect(getModuleStatistics).toHaveBeenCalled())
    expect(screen.getByText("nothing")).toBeInTheDocument()
    first.unmount()
    vi.mocked(getModuleStatistics).mockRejectedValueOnce(new Error("down"))
    render(<Probe id="m2" />)
    expect(await screen.findByText("failed")).toBeInTheDocument()
  })
})
