import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key}:${JSON.stringify(vars)}` : key }))
import { BroadcastDelivery } from "./BroadcastDelivery"

describe("BroadcastDelivery", () => {
  it("counts the letters that were not sent apart from the sent ones", () => {
    const { container } = render(<BroadcastDelivery broadcast={{ SentCount: 1, FailedCount: 0, SkippedCount: 3 }} />)
    expect(container).toHaveTextContent("1 / 0")
    expect(screen.getByText('admin.notif.broadcast.skipped:{"count":3}')).toBeInTheDocument()
  })
  it("says nothing about skipped letters when there are none or the backend sends no count", () => {
    for (const SkippedCount of [0, undefined]) {
      const { container, unmount } = render(<BroadcastDelivery broadcast={{ SentCount: 4, FailedCount: 1, SkippedCount }} />)
      expect(container.textContent).toBe("4 / 1")
      unmount()
    }
  })
})
