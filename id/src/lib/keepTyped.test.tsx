// @vitest-environment jsdom
import { act, useState } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Input } from "@/components/ui/input"

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Field() {
  const [value, setValue] = useState("")
  return <><Input id="mail" value={value} onChange={(event) => setValue(event.target.value)} /><output>{value}</output></>
}

describe("what was typed before the page was ready", () => {
  it("stays in the field and reaches the form", async () => {
    const host = document.body.appendChild(document.createElement("div"))
    host.innerHTML = renderToString(<Field />)
    host.querySelector("input")!.value = "early@example.test"
    const root = await act(async () => hydrateRoot(host, <Field />))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    expect(host.querySelector("input")!.value).toBe("early@example.test")
    expect(host.querySelector("output")!.textContent).toBe("early@example.test")
    await act(async () => root.unmount())
    host.remove()
  })
})
