import { describe, expect, it, vi } from "vitest"

vi.mock("@/api/client", () => ({ apiPost: vi.fn().mockResolvedValue({}), apiGet: vi.fn(), apiDelete: vi.fn(), apiPut: vi.fn(), apiGetBlob: vi.fn() }))

import { apiPost } from "@/api/client"
import { deployVariant } from "@/api/exercises/deploy"
import { walkthroughHref } from "@/lib/exerciseRoutes"

describe("a walk through a module", () => {
  it("is addressed as a test without a lab and starts as one", async () => {
    expect(walkthroughHref("e", "v", "x")).toBe("/test?exercise=e&version=v&variant=x&nolab=1")
    await deployVariant("e", "v", "x", undefined, true)
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith("/api/exercises/e/versions/v/variants/x/deploy", { NoLab: true })
  })
})
