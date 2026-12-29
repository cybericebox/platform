// @vitest-environment jsdom
import { act } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { EmailOff } from "./EmailOff"

// Cloudflare takes the marker comments out of the response, so the served spans are empty.
it("hydrates without a mismatch after the markers were stripped", async () => {
  const page = <EmailOff><a href="mailto:help@example.test">help</a></EmailOff>
  const host = document.createElement("div")
  host.innerHTML = renderToString(page).replace(/<!--\/?email_off-->/g, "")
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  await act(async () => { hydrateRoot(host, page) })
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
})
