// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"

import { Tooltip } from "./tooltip"

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => { document.body.innerHTML = "" })

describe("tooltip", () => {
  it("is never drawn inside the container of its trigger, and describes it", async () => {
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host)
    await act(async () => root.render(<header><Tooltip content="Повернутися до заходу"><a href="#back" aria-label="Назад">←</a></Tooltip></header>))
    const bubble = document.querySelector('[role="tooltip"]')!
    expect(bubble.parentElement!.parentElement).toBe(document.body)
    expect(host.contains(bubble)).toBe(false)
    expect(host.querySelector("a")!.getAttribute("aria-describedby")).toBe(bubble.id)
    await act(async () => root.unmount())
  })
})
