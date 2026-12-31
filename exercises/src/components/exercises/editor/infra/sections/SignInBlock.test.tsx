import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, string | number>) => vars ? `${key} ${Object.values(vars).join(" ")}` : key }))

import { AccessSection } from "./AccessSection"
import { device, draftWith, FormHarness, readValues, Values } from "../test/harness"
import { emptyTopology, topologyToDTO, topologyToForm } from "@/lib/editor/schemas/infra"

function renderSection(disabled = false) {
  render(<FormHarness draft={draftWith([device()])}>
    <AccessSection variantIndex={0} deviceIndex={0} disabled={disabled} />
    <Values path="Variants.0.Topology.Devices.0.SignIn" />
  </FormHarness>)
}

describe("sign-in entries of a device", () => {
  it("adds an entry, hides the account once the learner has to find it and removes it", () => {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: "ed.c.signIn.add" }))
    fireEvent.change(screen.getByRole("textbox", { name: /ed.c.signIn.name/ }), { target: { value: "PostgreSQL" } })
    fireEvent.change(screen.getByRole("spinbutton", { name: /ed.c.access.port/ }), { target: { value: "5432" } })
    expect(readValues()).toMatchObject([{ Name: "PostgreSQL", Port: "5432", Find: false }])
    expect(screen.getByLabelText("ed.c.signIn.password", { selector: "input" })).toBeTruthy()
    fireEvent.click(screen.getByRole("switch", { name: "ed.c.signIn.find" }))
    expect(screen.queryByLabelText("ed.c.signIn.password", { selector: "input" })).toBeNull()
    expect(screen.getByRole("textbox", { name: /ed.c.signIn.note/ })).toBeTruthy()
  })

  it("offers nothing to add while read only", () => {
    renderSection(true)
    expect(screen.queryByRole("button", { name: "ed.c.signIn.add" })).toBeNull()
  })

  it("keeps the entries on the way to the form and back", () => {
    const entry = { Name: "db", Port: 5432, User: "app", Password: "{{var.p}}", Find: false }
    const form = topologyToForm({ ...emptyTopology(), Devices: [{ ...device(), SignIn: [entry] }] } as never).Devices[0]
    expect(form.SignIn).toEqual([{ Name: "db", Port: "5432", User: "app", Password: "{{var.p}}", Command: "", Find: false, Note: "" }])
    expect(topologyToDTO({ ...emptyTopology(), Devices: [form] }).Devices?.[0].SignIn).toEqual([{ Name: "db", Port: 5432, User: "app", Password: "{{var.p}}" }])
  })
})
