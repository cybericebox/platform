// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

const role = vi.hoisted(() => ({ value: "admin" }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ role: role.value }) }))
vi.mock("@/lib/origins", () => ({ adminOrigin: "https://admin.example.test" }))

import { failureText } from "@/lib/assistant/failure"
import { FailureNote } from "./FailureNote"

afterEach(cleanup)

const notSet = failureText("no inference is configured", "inference_not_set")

it("says in the page's words that no models are set, with the way there for full access only", () => {
  render(<FailureNote text={notSet} />)
  expect(screen.getByRole("alert").textContent).toContain("ще не знає, якими моделями")
  expect(screen.queryByRole("link")).toBeNull()
  cleanup()
  role.value = "super_admin"
  render(<FailureNote text={notSet} />)
  expect(screen.getByRole("link", { name: "Задати моделі" }).getAttribute("href")).toBe("https://admin.example.test/cyber-brain")
})
