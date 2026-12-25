import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AssistantEvent } from "./types"

const redirect = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (original) => ({ ...(await original<typeof import("@/api/client")>()), redirectRequiredAuth: redirect }))

import { createHttpSource } from "./httpSource"

function sse(text: string, status = 200): Response {
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text))
      controller.close()
    },
  }), { status, headers: { "Content-Type": "text/event-stream" } })
}

/** Subscribes and resolves with what arrived once the stream has been read to its end. */
function collect(afterSeq: number) {
  const events: AssistantEvent[] = []
  return new Promise<{ events: AssistantEvent[]; cause: unknown }>((resolve) => {
    createHttpSource().subscribe("s 1", afterSeq, (event) => events.push(event), (cause) => resolve({ events, cause }))
  })
}

describe("http source: a save that still runs", () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([["pending", true], ["none", false], ["done", false], ["failed", false]])("reads the state %s of the session's save", async (state, running) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ Status: { Code: 0 }, Data: { State: state } }), { headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    await expect(createHttpSource().saveRunning("s 1")).resolves.toBe(running)
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.localhost/api/assistant/sessions/s%201/save")
  })
})

describe("http source: the event stream", () => {
  const fetchMock = vi.fn()
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); redirect.mockReset() })
  afterEach(() => { vi.unstubAllGlobals() })

  it("asks for the events after the last one it has, with the session cookie and no custom header", async () => {
    fetchMock.mockResolvedValue(sse(""))
    await collect(41)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.localhost/api/assistant/sessions/s%201/events?after=41")
    expect(init.credentials).toBe("include")
    expect(Object.keys(init.headers)).toEqual(["Accept"])
  })

  it("delivers the events it understands in order and reports the end of the stream as a drop", async () => {
    fetchMock.mockResolvedValue(sse(
      "id: 1\nevent: status\ndata: {\"status\":\"talking\"}\n\n"
      + "id: 2\nevent: from_the_future\ndata: {}\n\n"
      + "id: 3\nevent: delta\ndata: {\"id\":\"a1\",\"text\":\"hi\"}\n\n"))
    const { events, cause } = await collect(0)
    expect(events.map((event) => [event.seq, event.type])).toEqual([[1, "status"], [3, "delta"]])
    expect(cause).toBeInstanceOf(Error)
  })

  it("reports a refused request as a drop with its status", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 503 }))
    const { events, cause } = await collect(0)
    expect(events).toEqual([])
    expect(cause).toMatchObject({ status: 503 })
  })

  it("sends the author to sign in when the session has expired, without reporting a drop", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 401, headers: { "X-Sign-In-URL": "https://id.localhost/sign-in/" } }))
    const onDrop = vi.fn()
    createHttpSource().subscribe("s1", 0, vi.fn(), onDrop)
    await vi.waitFor(() => expect(redirect).toHaveBeenCalledWith("https://id.localhost/sign-in/"))
    expect(onDrop).not.toHaveBeenCalled()
  })

  it("stays silent after the page unsubscribes", async () => {
    let fail: (cause: unknown) => void = () => {}
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      fail = reject
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
    }))
    const onDrop = vi.fn()
    const stop = createHttpSource().subscribe("s1", 0, vi.fn(), onDrop)
    stop()
    fail(new Error("late"))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onDrop).not.toHaveBeenCalled()
  })
})
