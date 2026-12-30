// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"
import { toast, ToastProvider } from "./toast"

afterEach(cleanup)

it("keeps one toast for one id", () => {
  render(<ToastProvider>{null}</ToastProvider>)
  act(() => { toast.success("перше", { id: "saved" }); toast.success("друге", { id: "saved" }) })
  expect(screen.queryByText("перше")).toBeNull()
  expect(screen.getByText("друге")).toBeTruthy()
})
