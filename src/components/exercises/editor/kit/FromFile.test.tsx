import { useState } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { firstColumn } from "@/lib/textFile"
import { FromFile } from "./FromFile"

vi.mock("@/i18n/useT", () => ({ useT: () => (key: string, vars?: Record<string, string>) => vars ? `${key} ${Object.values(vars).join(" ")}` : key }))

function Field({ convert }: { convert?: (text: string) => string }) {
  const [value, setValue] = useState("typed")
  return <FromFile value={value} onText={setValue} maxBytes={1024} convert={convert}>
    <textarea aria-label="field" value={value} onChange={(event) => setValue(event.target.value)} />
  </FromFile>
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "field" })
const choose = (file: File) => fireEvent.change(document.querySelector("[data-from-file]")!, { target: { files: [file] } })

describe("FromFile", () => {
  it("fills the field from a chosen or dropped file, names it and clears it", async () => {
    render(<Field />)
    choose(new File(["echo 1\n"], "init.sh"))
    await waitFor(() => expect(field().value).toBe("echo 1\n"))
    expect(screen.getByText("init.sh")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "admin.files.clear init.sh" }))
    expect(field().value).toBe("")
    fireEvent.drop(field(), { dataTransfer: { files: [new File(["echo 2"], "second.sh")], types: ["Files"] } })
    await waitFor(() => expect(field().value).toBe("echo 2"))
    // edited by hand: it is no longer that file
    fireEvent.change(field(), { target: { value: "echo 3" } })
    expect(screen.queryByText("second.sh")).not.toBeInTheDocument()
  })

  it("leaves the field and says why for a binary or a large file", async () => {
    render(<Field />)
    choose(new File([new Uint8Array([0, 1, 2])], "a.out"))
    expect(await screen.findByRole("alert")).toHaveTextContent("admin.files.binary")
    choose(new File(["x".repeat(2000)], "big.txt"))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("admin.files.tooBig 1"))
    expect(field().value).toBe("typed")
  })

  it("takes what the field asks of the file", async () => {
    render(<Field convert={firstColumn} />)
    choose(new File(["ICE{a},1\nICE{b},2\n"], "flags.csv"))
    await waitFor(() => expect(field().value).toBe("ICE{a}\nICE{b}"))
  })
})
