// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"

import { redirectToSignIn, redirectToSignInAgain } from "./auth"

const HERE = "https://id.cybericebox.local/profile/?tab=security&section=passkeys"

describe("redirectToSignInAgain", () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = () => vi.stubGlobal("location", { ...window.location, href: HERE, origin: "https://id.cybericebox.local" })

  it.each([undefined, "https://id.cybericebox.local/sign-in/"])("adds reauth=1 and the way back (%s)", (signInUrl) => {
    stub()
    redirectToSignInAgain(signInUrl)
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe(HERE)
  })

  it("leaves the ordinary redirect of a missing session alone", () => {
    stub()
    redirectToSignIn()
    expect(new URL(window.location.href).searchParams.has("reauth")).toBe(false)
  })
})
