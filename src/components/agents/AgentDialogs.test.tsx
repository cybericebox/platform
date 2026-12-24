import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { EnrollDialog, ReconnectDialog } from "./AgentDialogs"
import { enrollAgent, reconnectAgent, type Agent } from "@/api/agents"

vi.mock("@/api/agents", () => ({ enrollAgent: vi.fn(), reconnectAgent: vi.fn(), updateAgent: vi.fn() }))

it("validates every invalid enrollment field beside that control before contacting the API", () => {
  render(<EnrollDialog onClose={() => {}} onDone={() => {}} />)
  const submit = () => fireEvent.submit(document.querySelector("form")!)
  const fill = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } })
  const invalid = (id: string) => {
    const group = document.getElementById(id)!.closest('[role="group"]')!
    expect(group).toHaveAttribute("aria-invalid", "true")
    expect(group).toContainElement(document.getElementById(group.getAttribute("aria-describedby")!))
  }
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  fill("agent-priority", "")
  submit()
  for (const id of ["agent-name", "agent-endpoint", "agent-priority"]) invalid(id)
  expect(screen.getAllByRole("alert")).toHaveLength(3)
  fill("agent-name", "Cluster")
  expect(screen.getAllByRole("alert")).toHaveLength(2)
  fill("agent-endpoint", "agent.test:443")
  fill("agent-priority", "1")
  submit()
  // The second step opens clean: its errors show only after its own button.
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  submit()
  invalid("agent-token")
  expect(screen.getAllByRole("alert")).toHaveLength(1)
  expect(enrollAgent).not.toHaveBeenCalled()
})

const CERT = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----"
const KEY = "-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----"

const openReconnect = () => {
  render(<ReconnectDialog agent={{ ID: "a1", Name: "Lab" } as Agent} onClose={() => {}} onDone={() => {}} />)
  fireEvent.click(screen.getByRole("button", { name: /Сертифікат CA сервера/ }))
  return document.getElementById("agent-reconnect-ca") as HTMLTextAreaElement
}
const choose = (file: File) => fireEvent.change(document.getElementById("agent-reconnect-ca-file")!, { target: { files: [file] } })

it("fills the CA field from a chosen or dropped file and clears it", async () => {
  const field = openReconnect()
  choose(new File([CERT], "ca.crt"))
  await waitFor(() => expect(field.value).toBe(`${CERT}\n`))
  expect(screen.getByText("ca.crt")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: /ca\.crt/ }))
  expect(field.value).toBe("")
  fireEvent.drop(field, { dataTransfer: { files: [new File([CERT], "chain.pem")], types: ["Files"] } })
  await waitFor(() => expect(screen.getByText("chain.pem")).toBeInTheDocument())
})

it("says why a file is refused and never puts its content into the field", async () => {
  const field = openReconnect()
  choose(new File([KEY], "server.key.pem"))
  expect(await screen.findByRole("alert")).toHaveTextContent("приватний ключ")
  expect(field.value).toBe("")
  expect(screen.queryByText("server.key.pem")).not.toBeInTheDocument()
})

it("checks pasted text before sending it", async () => {
  vi.mocked(reconnectAgent).mockResolvedValue({ ID: "a1" } as Agent)
  const field = openReconnect()
  fireEvent.change(document.getElementById("agent-reconnect-token")!, { target: { value: "one-time" } })
  for (const [text, message] of [[KEY, "приватний ключ"], ["not a certificate", "немає сертифіката"]]) {
    fireEvent.change(field, { target: { value: text } })
    fireEvent.submit(document.querySelector("form")!)
    expect(screen.getByRole("alert")).toHaveTextContent(message!)
  }
  expect(reconnectAgent).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: `comment\n${CERT}` } })
  fireEvent.submit(document.querySelector("form")!)
  await waitFor(() => expect(reconnectAgent).toHaveBeenCalledWith("a1", "one-time", `${CERT}\n`))
})
