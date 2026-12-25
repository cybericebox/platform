// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const apiGet = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ usePathname: () => "/nope" }))
vi.mock("@/api/client", async (original) => ({ ...(await original<typeof import("@/api/client")>()), apiGet }))
vi.mock("@/components/user-menus/InboxButton", () => ({ InboxButton: () => <button data-bell /> }))
vi.mock("@/components/profile/AccountMenu", () => ({ AccountMenu: () => <button data-account /> }))

import { ErrorFrame } from "./ErrorFrame"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("the frame of the 404 and error pages", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    apiGet.mockReset()
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  const render = async () => {
    await act(async () => { root.render(<ErrorFrame><main id="main">lost</main></ErrorFrame>) })
  }
  const places = () => host.querySelectorAll("[data-placeholder]")

  it("keeps the places of the bell, the avatar and the footer while the account is asked", async () => {
    apiGet.mockReturnValue(new Promise(() => {}))
    await render()
    expect(places()).toHaveLength(2)
    expect(host.querySelector("footer")?.className).toContain("invisible")
  })

  it("a guest has the logo alone and the footer", async () => {
    apiGet.mockRejectedValue(new Error("401"))
    await render()
    expect(places()).toHaveLength(0)
    expect(host.querySelector("[data-bell], [data-account]")).toBeNull()
    expect(host.querySelector("footer")?.className).not.toContain("invisible")
    expect(apiGet).toHaveBeenCalledWith("/api/auth/account", undefined, { required: false })
  })

  it("a signed-in person has the bell and the account menu, and no footer as on the profile", async () => {
    apiGet.mockResolvedValue({ ID: "u1" })
    await render()
    expect(host.querySelector("[data-bell]")).not.toBeNull()
    expect(host.querySelector("[data-account]")).not.toBeNull()
    expect(host.querySelector("footer")).toBeNull()
  })
})
