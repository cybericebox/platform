import { describe, expect, it, vi } from "vitest"
import { render, waitFor } from "@testing-library/react"
import { EventSourcePicker } from "./EventSourcePicker"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const get = vi.hoisted(() => vi.fn(async (url: string) => ({ Items: [], Total: 0, Page: 1, PageSize: 20, url })))
vi.mock("@/api/client", async (original) => ({ ...(await original<typeof import("@/api/client")>()), apiGet: get }))

describe("the source of a new event", () => {
  it("asks only for the events the person may copy", async () => {
    render(<EventSourcePicker value={null} onChange={() => {}} help={null} />)
    await waitFor(() => expect(get).toHaveBeenCalled())
    expect(new URL(get.mock.calls[0][0], "http://api").searchParams.get("copySource")).toBe("true")
  })
})
