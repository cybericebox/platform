import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Button } from "@/components/ui/button"
import { scrubbedAddress } from "@ui/security/scrubAddress"

describe("a page not ready yet", () => {
  it("cannot send its form: the submit button is disabled in the server HTML and keeps its look", () => {
    const html = renderToString(createElement(Button, { type: "submit" }, "Увійти"))
    expect(html).toContain("disabled")
    expect(html).toContain("data-preparing")
    expect(renderToString(createElement(Button, { type: "button" }, "Показати"))).not.toContain("disabled=")
  })

  it("takes the values of a form out of the address, and keeps what its links carry", () => {
    expect(scrubbedAddress("https://id.example.test/sign-in/?Email=a%40b.test&Password=x&return_to=%2Fp")).toBe("/sign-in/?return_to=%2Fp")
    expect(scrubbedAddress("https://id.example.test/profile/?NewPassword=x&ConfirmPassword=x")).toBe("/profile/")
    expect(scrubbedAddress("https://id.example.test/reset-password/?code=abc")).toBeNull()
    expect(scrubbedAddress("https://id.example.test/setup/?token=abc")).toBeNull()
  })
})
