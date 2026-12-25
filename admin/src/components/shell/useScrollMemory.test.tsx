import { afterEach, describe, expect, it } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useScrollMemory } from "./useScrollMemory"

function Frame({ page }: { page: string }) {
  useScrollMemory()
  return <main data-admin-scroll-root><p>{page}</p><div key={page} data-scroll-memory data-testid="table" /></main>
}

const go = async (path: string) => {
  await act(async () => {
    window.history.pushState(null, "", path)
    window.dispatchEvent(new PopStateEvent("popstate"))
  })
}

afterEach(() => window.history.replaceState(null, "", "/"))

describe("scroll memory", () => {
  it("puts the page and its table back where they were after a history step", async () => {
    window.history.replaceState(null, "", "/events")
    const view = render(<Frame page="list" />)
    const main = screen.getByRole("main")
    main.scrollTop = 120
    fireEvent.scroll(main)
    screen.getByTestId("table").scrollTop = 40
    fireEvent.scroll(screen.getByTestId("table"))

    window.history.pushState(null, "", "/events/detail?id=1")
    view.rerender(<Frame page="detail" />)
    main.scrollTop = 0
    fireEvent.scroll(main)

    await go("/events")
    view.rerender(<Frame page="list" />)
    await waitFor(() => expect(main.scrollTop).toBe(120))
    expect(screen.getByTestId("table").scrollTop).toBe(40)
  })
})
