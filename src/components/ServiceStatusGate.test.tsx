import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { confirmServiceUnavailable, getServiceStatus, reportServiceAvailable, onServiceRestored, reportServiceUnavailable } from "@/lib/serviceStatus"
import { ServiceStatusGate } from "./ServiceStatusGate"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, string | number>) => vars ? `${key} ${Object.values(vars).join(" ")}` : key }))
vi.mock("@/lib/origins", async (importOriginal) => ({ ...await importOriginal<object>(), apiOrigin: "https://api.test" }))

const reload = vi.fn()
Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload } })

afterEach(() => {
  act(() => { reportServiceAvailable() })
  reload.mockClear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("ServiceStatusGate", () => {
  it("shows the modal after one failed probe, about 15 s after the first failure", async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
    vi.stubGlobal("fetch", fetch)
    render(<><h1>page</h1><ServiceStatusGate /></>)

    act(() => { reportServiceUnavailable() })
    await act(async () => { await vi.advanceTimersByTimeAsync(14_999) })
    expect(fetch).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(fetch).toHaveBeenCalledOnce()
    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
    expect(screen.getByText("serviceGate.title")).toBeInTheDocument()
    expect(screen.getByText("serviceGate.nextTry 3")).toBeInTheDocument()
    // The page underneath stays rendered.
    expect(screen.getByText("page")).toBeInTheDocument()
  })

  it("shows nothing when the API is back before the first probe (10 s)", async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 401 }))
    vi.stubGlobal("fetch", fetch)
    render(<ServiceStatusGate />)
    act(() => { reportServiceUnavailable() })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(fetch).toHaveBeenCalledOnce()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(getServiceStatus()).toBe("up")
  })

  it("stops the grace period when the status is reset elsewhere", async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
    vi.stubGlobal("fetch", fetch)
    render(<ServiceStatusGate />)
    act(() => { reportServiceUnavailable() })
    act(() => { reportServiceAvailable() })
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })

  it("tries again on the 3/5 s backoff, hides once the API answers and tells the blocks to read again without reloading the page", async () => {
    vi.useFakeTimers()
    const restored = vi.fn()
    const unsubscribe = onServiceRestored(restored)
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
    vi.stubGlobal("fetch", fetch)
    reportServiceUnavailable()
    confirmServiceUnavailable()
    render(<ServiceStatusGate />)

    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(fetch).toHaveBeenCalledOnce()
    expect(screen.getByText("serviceGate.nextTry 5")).toBeInTheDocument()

    fetch.mockResolvedValue(new Response("{}", { status: 401 }))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(getServiceStatus()).toBe("up")
    expect(restored).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("does not overlap a manual retry with the automatic try", async () => {
    const fetch = vi.fn(() => new Promise<Response>(() => {}))
    vi.stubGlobal("fetch", fetch)
    reportServiceUnavailable()
    confirmServiceUnavailable()
    vi.useFakeTimers()
    render(<ServiceStatusGate />)
    fireEvent.click(screen.getByRole("button", { name: "serviceGate.retryNow" }))
    expect(fetch).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it("with a site header: covers only the content, the header and the side menu stay usable", async () => {
    reportServiceUnavailable()
    confirmServiceUnavailable()
    const page = (title: string) => <div id="app-root"><aside>menu</aside><header className="ib-topbar">bar</header><main key={title}>{title}</main><footer>foot</footer></div>
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { top: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}), bottom: this.tagName === "HEADER" ? 56 : 0, left: this.tagName === "MAIN" ? 240 : 0 } as DOMRect
    })
    const app = render(page("first"))
    const gate = render(<ServiceStatusGate />)
    const dialog = screen.getByRole("alertdialog")
    expect(dialog).not.toHaveAttribute("aria-modal")
    expect(dialog.parentElement).toHaveStyle({ top: "56px", left: "240px", zIndex: "39" })
    expect(screen.getByRole("button", { name: "serviceGate.retryNow" })).toHaveFocus()
    expect(document.getElementById("app-root")).not.toHaveAttribute("inert")
    for (const covered of [screen.getByText("first"), screen.getByText("foot")]) expect(covered).toHaveAttribute("inert")
    for (const free of [screen.getByText("menu"), screen.getByText("bar")]) expect(free).not.toHaveAttribute("inert")
    // another screen replaced the content: the new one is covered too
    await act(async () => { app.rerender(page("second")) })
    expect(screen.getByText("second")).toHaveAttribute("inert")
    expect(screen.getByText("second")).toHaveClass("ib-service-down-behind")
    gate.unmount()
    expect(screen.getByText("second")).not.toHaveAttribute("inert")
    expect(screen.getByText("foot")).not.toHaveClass("ib-service-down-behind")
    rect.mockRestore()
    app.unmount()
  })

  it("dims and inerts the app root behind the card when there is no site header, and releases it after", () => {
    reportServiceUnavailable()
    confirmServiceUnavailable()
    const { unmount } = render(<div id="app-root"><button>behind</button></div>)
    const root = document.getElementById("app-root")!
    const gate = render(<ServiceStatusGate />)
    expect(root).toHaveAttribute("inert")
    expect(root).toHaveClass("ib-service-down-behind")
    expect(screen.getByRole("button", { name: "serviceGate.retryNow" })).toHaveFocus()
    expect(screen.getByRole("alertdialog")).toHaveAttribute("aria-modal", "true")
    gate.unmount()
    expect(root).not.toHaveAttribute("inert")
    expect(root).not.toHaveClass("ib-service-down-behind")
    unmount()
  })
})
