import { describe, expect, it } from "vitest"
import { z } from "zod"

import "./instrumentation-client"

describe("client setup", () => {
  it("keeps zod from compiling its parsers, which the content security policy refuses", () => {
    expect(z.config().jitless).toBe(true)
  })
})
