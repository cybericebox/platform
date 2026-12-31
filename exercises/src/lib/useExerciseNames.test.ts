import { renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/api/exercises/catalog", () => ({ getExercise: vi.fn() }))
vi.mock("@/api/exercises/versions", () => ({
  getVersion: vi.fn(async (exerciseId: string) => ({ Variants: exerciseId === "two" ? [{ ID: "a" }, { ID: "b" }] : [{ ID: "a" }] })),
}))

import { useVariantNumbers } from "./useExerciseNames"

const items = [
  { DeployID: "d1", ExerciseID: "two", VersionID: "v", VariantID: "b" },
  { DeployID: "d2", ExerciseID: "one", VersionID: "v", VariantID: "a" },
]

describe("useVariantNumbers", () => {
  it("numbers the variant only of a module that has more than one", async () => {
    const { result } = renderHook(() => useVariantNumbers(items))
    await waitFor(() => expect(result.current).toEqual({ d1: 2 }))
  })
})
