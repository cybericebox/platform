import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

/** How often the page asks for a lab that is not ready yet (useDeployTest). */
const POLL_MS = 4000
const push = vi.fn()
const replace = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("@/components/ErrorPage", () => ({ ErrorPage: ({ title, body }: { title?: string; body?: string }) => <div role="alert">{title ?? body}</div> }))
// The canvas is the editor's: here it only lets a test click a node by its device ID.
vi.mock("@/components/exercises/TopologyDiagram", () => ({
  TopologyDiagram: ({ nodeStatus, onNodeSelect }: { nodeStatus?: Record<string, string>; onNodeSelect?: (id: string) => void }) => <div data-testid="diagram">
    {Object.keys(nodeStatus ?? {}).map((id) => <button key={id} type="button" data-node={id} onClick={() => onNodeSelect?.(id)}>{`node ${id}`}</button>)}
  </div>,
}))
vi.mock("@/components/exercises/editor/test/ConsolePanel", () => ({
  ConsolePanel: ({ device, access, port, onClose }: { device: string; access: string; port: number; onClose: () => void }) =>
    <div data-testid="console" data-access={access} data-port={port}>{device}<button type="button" onClick={onClose}>{`close ${access} ${device}`}</button></div>,
}))
vi.mock("@/components/exercises/AttachmentDownload", () => ({ AttachmentDownload: ({ file }: { file: { Name: string } }) => <span>{file.Name}</span> }))
vi.mock("@/api/exercises/catalog", () => ({ getExercise: vi.fn() }))
vi.mock("@/api/exercises/versions", async (original) => ({ ...(await original<object>()), getVersion: vi.fn() }))
vi.mock("@/api/exercises/capabilities", () => ({ getExerciseCapabilities: vi.fn() }))
vi.mock("@/api/exercises/deploy", () => ({
  listDeploys: vi.fn(), deployStatus: vi.fn(), deployVariant: vi.fn(), destroyDeploy: vi.fn(), extendDeploy: vi.fn(), openDeployLink: vi.fn(),
  checkDeployFlag: vi.fn(), checkDeployChoice: vi.fn(), runDeployChecks: vi.fn(), resetDeployDevice: vi.fn(), setDeployDeviceRescue: vi.fn(), getDeployDossier: vi.fn(),
}))

import { checkDeployChoice, checkDeployFlag, deployStatus, deployVariant, destroyDeploy, getDeployDossier, listDeploys, resetDeployDevice, type DeployListItem, type DeployStatus } from "@/api/exercises/deploy"
import { getExerciseCapabilities } from "@/api/exercises/capabilities"
import { getExercise } from "@/api/exercises/catalog"
import { getVersion } from "@/api/exercises/versions"
import { t } from "@/i18n/t"
import { ApiError } from "@/api/client"
import { ModulePlayer } from "./ModulePlayer"

const device = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  ID: id, Name: name, Type: "node", Profile: "container", Image: "x", ResourcePreset: "small", Interfaces: [], Command: [], Args: [], Persistence: null,
  Access: [{ Kind: "terminal" }], Bootstrap: { Timeout: "30s", Env: [], Files: [], Script: "", Interpreter: "" }, ...extra,
})
const variant = {
  ID: "var1", Index: 1, Note: "", Weight: 1,
  Tasks: [
    { ID: "t1", Key: "theory", Name: "Протокол", Difficulty: "easy", Requires: [], Description: null, Attachments: [], Placeholders: [], Hints: [], Check: { Answer: { Type: "text", Values: [] } } },
    { ID: "t2", Key: "ospf", Name: "Налаштуйте OSPF", Difficulty: "medium", Requires: ["theory"], Description: null, Attachments: [], Placeholders: [], Hints: [],
      Check: { State: { Mode: "once", Interval: "30s", Manual: true, Conditions: [{ DeviceID: "d1", Process: { Name: "ospfd" } }, { DeviceID: "d1", Port: { Port: 2604 } }] } } },
  ],
  Topology: { Variables: [], Devices: [device("d1", "r1"), device("d2", "srv"), device("g1", "attack", { Type: "vpn_gateway", DHCP: true, DHCPRanges: [], Interfaces: [], Access: [] })], Connections: [], VisualRender: null },
}
const item: DeployListItem = { DeployID: "d1", Lab: "", ExerciseID: "ex1", VersionID: "v1", VariantID: "var1", CreatedAt: "2026-11-12T10:00:00Z", ExpiresAt: new Date(Date.now() + 3_600_000).toISOString(), Tasks: [] }
const status = (extra: Partial<DeployStatus>): DeployStatus => ({ Phase: "Provisioning", Ready: false, Gateways: [], ExpiresAt: item.ExpiresAt, ...extra })
const ready = (extra: Partial<DeployStatus> = {}) => status({ Phase: "Ready", Ready: true, VPNConfig: "x", VPNConnected: false,
  Gateways: [{ Name: "attack", Kind: "vpn" as const, CIDR: "10.128.1.0/24", Ready: true }],
  Devices: [{ Name: "r1", Ready: true }, { Name: "srv", Ready: true }], ...extra })
const version = (changed: object = {}, extra: object = {}) => ({ ID: "v1", Variants: [{ ...variant, ...changed }], Resources: null, ...extra }) as never

function open(initial = { deploy: "d1" as string | null, version: null as string | null, variant: null as string | null, minutes: null as number | null }) {
  return render(<ModulePlayer exerciseId="ex1" initial={initial} />)
}
const media = (wide: boolean) => { window.matchMedia = ((query: string) => ({ matches: wide, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia }
const tab = (name: "task" | "infra") => screen.getByRole("tab", { name: new RegExp(t(`academy.player.tab.${name}`)) })
const infra = async () => { fireEvent.click(await screen.findByRole("tab", { name: new RegExp(t("academy.player.tab.infra")) })) }
/** A step of the list at the left, by its number and name. */
const step = async (name: RegExp) => { fireEvent.click(within(await screen.findByRole("navigation", { name: t("ed.d.rail.nav") })).getByRole("button", { name })) }
const answerButton = () => screen.getByRole("button", { name: t("academy.player.answer.save") })
// Under the steps, and under the step's chooser on a phone: the styles show one of the two.
const progress = () => screen.getAllByRole("progressbar", { name: t("academy.player.progress") })[0].getAttribute("aria-valuenow")
const right = () => screen.queryAllByRole("img", { name: t("academy.player.answer.right") })
const tiles = (name: string) => screen.getAllByRole("button", { name })

describe("ModulePlayer on a run", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    window.localStorage.clear()
    media(true)
    vi.mocked(listDeploys).mockResolvedValue([item])
    vi.mocked(getDeployDossier).mockResolvedValue({ Declared: false, Links: [], Forbidden: [], Credentials: [], Topology: "full", Operates: [] })
    vi.mocked(getExercise).mockResolvedValue({ ID: "ex1", Name: "Маршрутизація" } as never)
    vi.mocked(getVersion).mockResolvedValue(version())
    vi.mocked(getExerciseCapabilities).mockResolvedValue({ Laboratories: true } as never)
  })

  it("queue: the place in the queue on the infrastructure tab, the task can already be read", async () => {
    vi.mocked(deployStatus).mockResolvedValue(status({ Phase: "Queued", Devices: [], Queue: { Position: 2, Length: 3, Reason: "WaitingForTurn", Message: "", Pods: 3, Pending: 3 } }))
    open()
    expect(await screen.findByRole("heading", { level: 2, name: "Протокол" })).toBeTruthy()
    // the answer's row stands from the start: the words take the field's place, the button rests
    expect(screen.getByText(t("academy.player.line.starting"))).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.getByRole("button", { name: t("academy.player.answer.save") })).toBeDisabled()
    await infra()
    expect(await screen.findByText(t("ed.d.dock.queue", { position: 2, length: 3 }))).toBeTruthy()
  })

  it("a long start shows every machine with its stage and the initialization attempt of the one that retries", async () => {
    vi.mocked(deployStatus).mockResolvedValue(status({ Devices: [{ Name: "r1", Ready: true }, { Name: "srv", Ready: false, Bootstrap: { Phase: "pending", Attempts: 2, Reason: "" } }] }))
    vi.useFakeTimers()
    try {
      open()
      await act(() => vi.advanceTimersByTimeAsync(0))
      fireEvent.click(tab("infra"))
      expect(screen.queryByText(t("ed.d.dev.initializing", { n: 2, max: 3 }))).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(31_000))
      expect(screen.getByText(t("ed.d.dev.initializing", { n: 2, max: 3 }))).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it("a lab without a VPN gateway has no VPN row, one with a gateway has it", async () => {
    vi.mocked(getVersion).mockResolvedValue(version({ Topology: { ...variant.Topology, Devices: variant.Topology.Devices.filter((entry) => entry.Type === "node") } }))
    vi.mocked(deployStatus).mockResolvedValue(ready({ Gateways: [] }))
    const first = open()
    await infra()
    await screen.findByRole("list", { name: t("academy.player.machines") })
    expect(screen.queryByRole("button", { name: t("academy.player.vpn.connectShort") })).toBeNull()
    first.unmount()
    vi.mocked(getVersion).mockResolvedValue(version())
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await infra()
    expect(await screen.findByRole("button", { name: t("academy.player.vpn.connectShort") })).toBeTruthy()
  })

  it("answers through the real check, keeps the answer with its mark, and counts the step", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(checkDeployFlag).mockResolvedValueOnce({ Correct: false }).mockResolvedValue({ Correct: true })
    const first = open()
    const input = await screen.findByRole("textbox")
    // nothing of the author's stands in the task
    expect(screen.queryByText(t("ed.d.author.title"))).toBeNull()
    fireEvent.change(input, { target: { value: "rip" } })
    await waitFor(() => expect(answerButton()).toBeEnabled())
    fireEvent.click(answerButton())
    expect(await screen.findByRole("img", { name: t("academy.player.answer.wrong") })).toBeTruthy()
    fireEvent.change(input, { target: { value: "ospf" } })
    fireEvent.click(answerButton())
    await waitFor(() => expect(checkDeployFlag).toHaveBeenLastCalledWith("d1", "t1", "ospf"))
    await waitFor(() => expect(right()).toHaveLength(1))
    // checked: the button rests until the answer is changed
    expect(screen.getByRole("button", { name: t("academy.player.answer.saved") })).toBeDisabled()
    expect(input).toHaveAttribute("readonly")
    expect((input as HTMLInputElement).value).toBe("ospf")
    expect(progress()).toBe("50")
    first.unmount()
  })

  it("what was solved in the run stays solved after a reload", async () => {
    vi.mocked(listDeploys).mockResolvedValue([{ ...item, SolvedTaskIDs: ["t1"] }])
    vi.mocked(deployStatus).mockResolvedValue(ready({ SolvedTaskIDs: ["t1"] }))
    open()
    await waitFor(() => expect(right()).toHaveLength(1))
    expect(progress()).toBe("50")
  })

  it("shows the server's last answer with its mark; a change stands over it, and nothing of it is kept in the browser", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ Answers: [{ TaskID: "t1", Value: "rip", Correct: false }] }))
    open()
    expect(await screen.findByRole("img", { name: t("academy.player.answer.wrong") })).toBeTruthy()
    const input = screen.getByRole("textbox") as HTMLInputElement
    expect(input.value).toBe("rip")
    fireEvent.change(input, { target: { value: "ospf" } })
    expect(input.value).toBe("ospf")
    expect(screen.queryByRole("img", { name: t("academy.player.answer.wrong") })).toBeNull()
    expect(Object.keys(window.localStorage)).toEqual([])
  })

  it("shows the server's chosen options", async () => {
    openWith("many")
    vi.mocked(deployStatus).mockResolvedValue(ready({ Answers: [{ TaskID: "t1", Options: ["o2"], Correct: true }] }))
    await waitFor(() => expect(right()).toHaveLength(1))
    expect(screen.getByRole("checkbox", { name: "UDP" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "TCP" })).not.toBeChecked()
    expect(progress()).toBe("50")
  })

  it("a theory step shows its blocks, has nothing to answer and is marked read", async () => {
    vi.mocked(getVersion).mockResolvedValue(version({ Tasks: [{ ...variant.Tasks[0], Kind: "theory", Content: [{ Type: "file", FileID: "f1", Name: "capture.pcap" }], Check: {} }, variant.Tasks[1]] }))
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    expect(await screen.findByText("capture.pcap")).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.queryByText(t("ed.d.task.noDescription"))).toBeNull()
    expect(screen.queryByText(/^Легка/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.read") }))
    expect(progress()).toBe("50")
  })

  it("no tags beside the title; a theory step is told by its book, green once read, and the step says it is done", async () => {
    vi.mocked(getVersion).mockResolvedValue(version({ Tasks: [{ ...variant.Tasks[0], Kind: "theory", Content: [], Check: {} }, variant.Tasks[1]] }))
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    const title = await screen.findByRole("heading", { level: 2, name: "Протокол" })
    expect(title.parentElement?.textContent).toBe("1Протокол")
    const rail = screen.getByRole("navigation", { name: t("ed.d.rail.nav") })
    expect(rail.querySelectorAll("[data-mark=theory]")).toHaveLength(1)
    expect(rail.querySelector("[data-mark=theory][data-done]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.read") }))
    expect(rail.querySelector("[data-mark=theory][data-done]")).not.toBeNull()
    expect(within(rail).getByRole("button", { name: t("academy.player.kind.done", { kind: "1. Протокол" }) })).toBeTruthy()
  })

  it("the last step offers the summary at any time: what is done and what is not, and it ends nothing", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ SolvedTaskIDs: ["t1"] }))
    open()
    await step(/2\. Налаштуйте OSPF/)
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.summary") }))
    expect(screen.getByRole("heading", { level: 2, name: t("academy.player.summary") })).toBeTruthy()
    expect(screen.getAllByText(t("academy.player.notDone"))).toHaveLength(1)
    expect(destroyDeploy).not.toHaveBeenCalled()
    // Back leads from the summary to the last step
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.prev") }))
    expect(screen.getByRole("heading", { level: 2, name: "Налаштуйте OSPF" })).toBeTruthy()
  })

  it("joined items make one step: named by the first, a row for each question, counted once all are right", async () => {
    const theory = (ID: string, Name: string, text: string, extra: object = {}) => ({ ...variant.Tasks[0], ID, Key: ID, Name, Kind: "theory", Check: {}, Content: [{ Type: "text", Doc: { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text }] }] } } }], ...extra })
    const ask = (ID: string, text: string) => ({ ...variant.Tasks[0], ID, Key: ID, Name: "Hidden " + ID, WithPrevious: true, Description: { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text }] }] } } })
    vi.mocked(getVersion).mockResolvedValue(version({ Tasks: [theory("a", "Журнал", "Читайте"), ask("q1", "Перше питання"), theory("b", "Прихована назва", "Ще трохи", { WithPrevious: true }), ask("q2", "Друге питання")] }))
    vi.mocked(deployStatus).mockResolvedValue(ready({ SolvedTaskIDs: ["q1"] }))
    open()
    expect(await screen.findByRole("heading", { level: 2, name: "Журнал" })).toBeTruthy()
    for (const text of ["Читайте", "Ще трохи"]) expect(screen.getByText(text)).toBeTruthy()
    expect(screen.queryByText("Прихована назва")).toBeNull()
    expect(screen.getByRole("textbox", { name: "Друге питання" })).toBeTruthy()
    expect(within(screen.getByRole("navigation", { name: t("ed.d.rail.nav") })).getByRole("button", { name: "1. Журнал" })).toBeTruthy()
    expect(progress()).toBe("50")
    vi.mocked(checkDeployFlag).mockResolvedValue({ Correct: true })
    fireEvent.change(screen.getByRole("textbox", { name: "Друге питання" }), { target: { value: "x" } })
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.answer.save") }))
    await waitFor(() => expect(progress()).toBe("100"))
    expect(checkDeployFlag).toHaveBeenCalledWith("d1", "q2", "x")
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.summary") }))
    expect(screen.getByText(t("academy.player.count", { done: 1, total: 1 }))).toBeTruthy()
  })

  it("says «VPN only» of a machine a gateway leads to, and «no direct access» of one none does", async () => {
    const quiet = (id: string, name: string) => device(id, name, { Access: [] })
    const gate = variant.Topology.Devices[2]
    vi.mocked(getVersion).mockResolvedValue(version({ Topology: { ...variant.Topology, Devices: [quiet("d1", "r1"), quiet("d2", "srv"), gate], Connections: [{ Endpoints: [{ DeviceID: "g1", Interface: "a" }, { DeviceID: "d1", Interface: "b" }] }] } }))
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await infra()
    expect(screen.getAllByText(t("academy.player.vpnOnly"))).toHaveLength(1)
    expect(screen.getAllByText(t("academy.player.noAccess"))).toHaveLength(1)
  })

  it("a module with a story opens on the legend, the tasks follow", async () => {
    vi.mocked(getVersion).mockResolvedValue(version({}, { Narrative: { CoverFileID: null, Story: { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: "Нічна зміна" }] }] } } } }))
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    expect(await screen.findByText("Нічна зміна")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.next") }))
    expect(screen.getByRole("heading", { level: 2, name: "Протокол" })).toBeTruthy()
  })

  // The run says how a task that is not a typed value is answered; what is right is never in it.
  function openWith(type: "one" | "many" | "match") {
    const items = (prefix: string, ...texts: string[]) => texts.map((Text, i) => ({ ID: `${prefix}${i + 1}`, Text }))
    const Answer = { Type: type, Options: [], Left: [], Right: [], ...(type === "match" ? { Left: items("l", "SSH", "HTTP"), Right: items("r", "22", "80") } : { Options: items("o", "TCP", "UDP") }) }
    vi.mocked(listDeploys).mockResolvedValue([{ ...item, Tasks: [{ TaskID: "t1", Name: "Протокол", Answer }] }])
    vi.mocked(getVersion).mockResolvedValue(version({ Tasks: [{ ...variant.Tasks[0], Check: { Answer: { Type: type } } }, variant.Tasks[1]] }))
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(checkDeployChoice).mockResolvedValue({ Correct: true })
    open()
  }

  it("one option: radio buttons with the run's items, sent as Options", async () => {
    openWith("one")
    const udp = await screen.findByRole("radio", { name: "UDP" })
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(answerButton()).toBeDisabled()
    fireEvent.click(screen.getByRole("radio", { name: "TCP" }))
    fireEvent.click(udp)
    await waitFor(() => expect(answerButton()).toBeEnabled())
    fireEvent.click(answerButton())
    await waitFor(() => expect(checkDeployChoice).toHaveBeenCalledWith("d1", "t1", { Options: ["o2"] }))
    await waitFor(() => expect(right()).toHaveLength(1))
  })

  it("many options: checkboxes; a wrong answer is marked and stays editable", async () => {
    openWith("many")
    fireEvent.click(await screen.findByRole("checkbox", { name: "TCP" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "UDP" }))
    vi.mocked(checkDeployChoice).mockResolvedValue({ Correct: false })
    await waitFor(() => expect(answerButton()).toBeEnabled())
    fireEvent.click(answerButton())
    await waitFor(() => expect(checkDeployChoice).toHaveBeenCalledWith("d1", "t1", { Options: ["o1", "o2"] }))
    expect(await screen.findByRole("img", { name: t("academy.player.answer.wrong") })).toBeTruthy()
    expect(screen.getByRole("checkbox", { name: "TCP" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "TCP" })).toBeEnabled()
    expect(screen.getByRole("button", { name: t("academy.player.answer.saved") })).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: "UDP" }))
    expect(answerButton()).toBeEnabled()
  })

  it("matching: a row for each left item; a taken item moves; sent as Matches once every row has its pair", async () => {
    openWith("match")
    const pick = async (row: string, option: RegExp) => {
      fireEvent.keyDown(await screen.findByRole("button", { name: t("ed.d.answer.pairFor", { item: row }) }), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitemradio", { name: option }))
    }
    await pick("SSH", /^80/)
    await pick("HTTP", /^80/) // moves 80 from SSH
    expect(answerButton()).toBeDisabled()
    await pick("SSH", /^22/)
    await waitFor(() => expect(answerButton()).toBeEnabled())
    fireEvent.click(answerButton())
    await waitFor(() => expect(checkDeployChoice).toHaveBeenCalledWith("d1", "t1", { Matches: [{ Left: "l1", Right: "r1" }, { Left: "l2", Right: "r2" }] }))
  })

  it("a task waits for its prerequisite and offers the way there", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await step(/2\. Налаштуйте OSPF/)
    expect(screen.getByText(t("ed.d.task.locked", { names: "«Протокол»" }))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.task.goTo", { name: "Протокол" }) }))
    expect(screen.getByRole("heading", { level: 2, name: "Протокол" })).toBeTruthy()
  })

  it("a failed initialization marks the infrastructure tab and says the laboratory's reason at the machine", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ Devices: [{ Name: "r1", Ready: true }, { Name: "srv", Ready: true, Bootstrap: { Phase: "failed", Attempts: 3, Reason: "script exited with 1" } }] }))
    open()
    expect(await screen.findByRole("img", { name: t("ed.d.chip.deviceFailed", { devices: "srv" }) })).toBeTruthy()
    await infra()
    expect(screen.getByText(t("ed.d.dev.initFailedReason", { reason: "script exited with 1" }))).toBeTruthy()
  })

  it("deploy failure: the reasons and \"Try again\", which starts again", async () => {
    vi.mocked(deployStatus).mockResolvedValue(status({ Phase: "Failed", Devices: [{ Name: "srv", Ready: false, Bootstrap: { Phase: "failed", Attempts: 3, Reason: "script exited with 1" } }] }))
    vi.mocked(deployVariant).mockResolvedValue({ DeployID: "d2", Lab: "" })
    open()
    await infra()
    expect(await screen.findByText(t("ed.d.fail.deploy"))).toBeTruthy()
    expect(screen.getByText(t("ed.d.dev.initFailedReason", { reason: "script exited with 1" }))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("error.load.retry") }))
    await waitFor(() => expect(deployVariant).toHaveBeenCalledWith("ex1", "v1", "var1"))
  })

  it("a start the server refused says the reason, and the retry starts again", async () => {
    vi.mocked(deployVariant).mockRejectedValueOnce(new Error("no way")).mockResolvedValue({ DeployID: "d2", Lab: "" })
    vi.mocked(deployStatus).mockResolvedValue(status({}))
    open({ deploy: null, version: "v1", variant: "var1", minutes: 120 })
    await infra()
    expect(await screen.findByText(/^Не вдалося запустити тест: /)).toBeTruthy()
    expect(deployVariant).toHaveBeenCalledWith("ex1", "v1", "var1", 120)
    fireEvent.click(screen.getByRole("button", { name: t("error.load.retry") }))
    await waitFor(() => expect(deployVariant).toHaveBeenCalledTimes(2))
  })

  it("a start refused for want of free room says what the person can do", async () => {
    vi.mocked(deployVariant).mockRejectedValueOnce(new ApiError(409, { Status: { Code: 72508 } }, "x", undefined, 72508))
    open({ deploy: null, version: "v1", variant: "var1", minutes: 120 })
    await infra()
    expect(await screen.findByText(t("ed.d.fail.noFreeRoom"))).toBeTruthy()
  })

  it.each([72509, 72523, 73103])("a start refused for want of room (%i) goes back to the module's start dialog", async (code) => {
    vi.mocked(deployVariant).mockRejectedValueOnce(new ApiError(409, { Status: { Code: code } }, "x", undefined, code))
    open({ deploy: null, version: "v1", variant: "var1", minutes: null })
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/detail?id=ex1&test=var1"))
  })

  it("a device with nothing to start is named in the refusal", async () => {
    vi.mocked(deployVariant).mockRejectedValueOnce(new ApiError(409, { Status: { Code: 73511, Context: { device: "web" } } }, "x", undefined, 73511))
    open({ deploy: null, version: "v1", variant: "var1", minutes: 120 })
    await infra()
    expect(await screen.findByText(new RegExp(t("ed.d.fail.commandUnknown", { device: "web" })))).toBeTruthy()
  })

  it("time over: says so and only offers to end", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ Expired: true }))
    open()
    expect(await screen.findByText(t("ed.d.expired"))).toBeTruthy()
    expect(tiles(t("academy.player.end.short")).length + screen.queryAllByRole("button", { name: t("ed.d.header.end") }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: t("academy.player.next") })).toBeNull()
  })

  it("the last ten minutes are warned of, and there is nothing to extend", async () => {
    const soon = new Date(Date.now() + 9 * 60_000).toISOString()
    vi.mocked(listDeploys).mockResolvedValue([{ ...item, ExpiresAt: soon }])
    vi.mocked(deployStatus).mockResolvedValue(ready({ ExpiresAt: soon }))
    open()
    expect(await screen.findByText(t("academy.player.line.ending"))).toBeTruthy()
    expect(screen.queryByRole("button", { name: t("ed.d.extend.action") })).toBeNull()
  })

  it("ending asks first (danger), names the operation, then destroys the lab and goes back", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(destroyDeploy).mockResolvedValue(undefined)
    open()
    await screen.findByRole("textbox")
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.end.short") }))
    expect(destroyDeploy).not.toHaveBeenCalled()
    expect(screen.getByText(t("ed.d.end.title"))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.end.confirm") }))
    await waitFor(() => expect(destroyDeploy).toHaveBeenCalledWith("d1"))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/detail?id=ex1"))
  })

  it("reset puts every machine of the run back and names the ones that refused", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(resetDeployDevice).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("busy"))
    open()
    await waitFor(() => expect(screen.getByRole("button", { name: t("academy.player.restart") })).toBeEnabled())
    fireEvent.click(screen.getByRole("button", { name: t("academy.player.restart") }))
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t("academy.player.restart") }))
    await waitFor(() => expect(resetDeployDevice).toHaveBeenCalledTimes(2))
    expect(await screen.findByText(/srv: /)).toBeTruthy()
    expect(deployVariant).not.toHaveBeenCalled()
  })

  it("the author's panel names the observation kind of every condition, per device", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ StateTasks: [{ TaskID: "t2", Key: "ospf", Mode: "once", Manual: true, Solved: false, SolvedAt: null, FirstSolvedAt: null, Known: true,
      Checks: [{ ID: "ospf:1", Known: true, Passed: false, FirstPassedAt: null, ChangedAt: null, Value: "", Detail: "ospfd is not running" }] }] }))
    open()
    await step(/2\. Налаштуйте OSPF/)
    expect(screen.queryByText("ospfd is not running")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("academy.player.author.title")) }))
    const check = document.querySelector('[data-check="ospf:1"]') as HTMLElement
    expect(within(check).getByText(t("ed.d.cond.process"))).toBeTruthy()
    expect(within(check).getByText(t("ed.d.cond.port"))).toBeTruthy()
    expect(within(check).getByText("ospfd is not running")).toBeTruthy()
    expect(within(check).getByText(t("ed.d.author.onDevice", { device: "r1" }))).toBeTruthy()
  })

  it("a click on a device in the schema picks its row, a click on a gateway picks none", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await infra()
    await screen.findByTestId("diagram")
    fireEvent.click(screen.getByRole("button", { name: "node g1" }))
    expect(document.querySelector("[data-selected]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "node d1" }))
    expect(document.querySelector("[data-selected]")?.getAttribute("data-device")).toBe("r1")
  })

  it("a declared dossier is a block of the infrastructure tab, read once the lab is ready", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(getDeployDossier).mockResolvedValue({ Declared: true, Links: [{ SerialPort: "serial0", Path: "/dev/ttyCON0", Device: "r1", ConsolePort: "console0", ConsoleKind: "login", Program: "" }],
      Forbidden: [], Credentials: [], Topology: "none", Operates: [] })
    open()
    await infra()
    expect(await screen.findByTestId("dossier")).toHaveTextContent("/dev/ttyCON0")
    expect(getDeployDossier).toHaveBeenCalledWith("d1")
  })

  it("keeps the schema when the dossier read fails; the dossier is not read before the lab is ready", async () => {
    vi.mocked(getVersion).mockResolvedValue(version({ Opponents: [{ Role: "defense", Band: 1, Goal: ["ospf"] }], Defender: { Seat: "r1" } }))
    vi.mocked(deployStatus).mockResolvedValueOnce(status({})).mockResolvedValue(ready())
    vi.mocked(getDeployDossier).mockRejectedValue(new Error("down"))
    vi.useFakeTimers()
    try {
      open()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(getDeployDossier).not.toHaveBeenCalled()
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
      expect(getDeployDossier).toHaveBeenCalledWith("d1")
      fireEvent.click(tab("infra"))
      expect(screen.getByTestId("diagram")).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("hides the schema when the human attacks (every opponent defends, no defender block)", async () => {
    vi.mocked(getVersion).mockResolvedValue(version({ Opponents: [{ Role: "defense", Band: 1, Goal: ["ospf"] }] }))
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await infra()
    await screen.findByRole("list", { name: t("academy.player.machines") })
    expect(screen.queryByTestId("diagram")).toBeNull()
  })

  describe("windows into the lab", () => {
    const web = { ...variant, Topology: { ...variant.Topology, Devices: [device("d1", "r1"), device("d2", "srv", { Access: [{ Kind: "terminal" }, { Kind: "http", Port: "8080" }] })] } }
    const lab = () => ready({ Gateways: [], Access: [{ Device: "srv", Port: 8080, Protocol: "http", URL: "https://srv.lab.test" }] as never })
    const way = async (kind: "terminal" | "web", name: string) => {
      const button = await screen.findByRole("button", { name: `${t(`academy.player.open.${kind}`)} ${name}` })
      await waitFor(() => expect(button).toBeEnabled())
      return button
    }
    const shown = () => screen.queryAllByTestId("console").map((node) => [node.getAttribute("data-access"), node.textContent?.replace(/close.*/, ""), node.getAttribute("data-port")])

    beforeEach(() => {
      vi.mocked(getVersion).mockResolvedValue(version(web))
      vi.mocked(deployStatus).mockResolvedValue(lab())
    })

    it("opens and closes a window from its machine, the web page by its port, never in a tab", async () => {
      const spy = vi.spyOn(window, "open")
      open()
      await infra()
      fireEvent.click(await way("terminal", "r1"))
      fireEvent.click(await way("web", "srv"))
      expect(shown()).toEqual([["terminal", "r1", "0"], ["http", "srv", "8080"]])
      fireEvent.click(await way("terminal", "r1"))
      fireEvent.click(screen.getByRole("button", { name: "close http srv" }))
      expect(shown()).toEqual([])
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    })

    it("a machine named in the task text opens its window", async () => {
      const task = { ...web.Tasks[0], Description: { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "variable", varName: "site" }] }] } }, Placeholders: [{ Kind: "external.link", Key: "site", DeviceName: "srv" }] }
      vi.mocked(getVersion).mockResolvedValue(version({ ...web, Tasks: [task, web.Tasks[1]] }))
      open()
      const link = await screen.findByText("srv", { selector: ".player-sheet a, .player-sheet button, .player-sheet button *, .player-sheet a *" })
      await waitFor(() => { fireEvent.click(link); expect(shown()).toEqual([["http", "srv", "8080"]]) })
    })

    it("on a narrow screen reaches every way in, also the fifth", async () => {
      media(false)
      const names = ["a", "b", "c", "e", "f"]
      vi.mocked(getVersion).mockResolvedValue(version({ Topology: { ...web.Topology, Devices: names.map((name) => device(name, name)) } }))
      vi.mocked(deployStatus).mockResolvedValue(ready({ Gateways: [], Devices: names.map((Name) => ({ Name, Ready: true })) }))
      open()
      await infra()
      for (const name of names) {
        const button = await way("terminal", name)
        fireEvent.click(button)
        expect(button, name).toHaveAttribute("aria-pressed", "true")
      }
    })
  })
})
