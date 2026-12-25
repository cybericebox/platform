import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

/** How often the view asks for a lab that is not ready yet (useDeployTest). */
const POLL_MS = 4000
const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("@/components/ErrorPage", () => ({ ErrorPage: ({ title, body }: { title?: string; body?: string }) => <div role="alert">{title ?? body}</div> }))
vi.mock("@/components/exercises/NoRoomPanel", () => ({ NoRoomPanel: () => <div>no room</div> }))
// The canvas is the editor's: here it only lets a test click a node by its device ID.
vi.mock("@/components/exercises/TopologyDiagram", () => ({
  TopologyDiagram: ({ nodeStatus, onNodeSelect }: { nodeStatus?: Record<string, string>; onNodeSelect?: (id: string) => void }) => <div data-testid="diagram">
    {Object.keys(nodeStatus ?? {}).map((id) => <button key={id} type="button" data-node={id} onClick={() => onNodeSelect?.(id)}>{`node ${id}`}</button>)}
  </div>,
}))
vi.mock("./ConsolePanel", () => ({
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

import { checkDeployChoice, checkDeployFlag, deployStatus, deployVariant, destroyDeploy, getDeployDossier, listDeploys, type DeployListItem, type DeployStatus } from "@/api/exercises/deploy"
import { getExerciseCapabilities } from "@/api/exercises/capabilities"
import { getExercise } from "@/api/exercises/catalog"
import { getVersion } from "@/api/exercises/versions"
import { t } from "@/i18n/t"
import { TestLabView } from "./TestLabView"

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

function open(initial = { deploy: "d1" as string | null, version: null as string | null, variant: null as string | null, minutes: null as number | null }) {
  return render(<TestLabView exerciseId="ex1" initial={initial} />)
}

describe("TestLabView", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    window.localStorage.clear()
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia
    vi.mocked(listDeploys).mockResolvedValue([item])
    vi.mocked(getDeployDossier).mockResolvedValue({ Declared: false, Links: [], Forbidden: [], Credentials: [], Topology: "full", Operates: [] })
    vi.mocked(getExercise).mockResolvedValue({ ID: "ex1", Name: "Маршрутизація" } as never)
    vi.mocked(getVersion).mockResolvedValue({ Variants: [variant], Resources: null } as never)
    vi.mocked(getExerciseCapabilities).mockResolvedValue({ Laboratories: true } as never)
  })

  it("queue: the first stage is the crest in the block with the place in the queue, and the tasks can already be read", async () => {
    vi.mocked(deployStatus).mockResolvedValue(status({ Phase: "Queued", Devices: [], Queue: { Position: 2, Length: 3, Reason: "WaitingForTurn", Message: "", Pods: 3, Pending: 3 } }))
    open()
    expect(await screen.findByText(t("ed.d.dock.queue", { position: 2, length: 3 }))).toBeTruthy()
    expect(screen.getByRole("status", { name: t("ed.d.chip.creating") })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Протокол" })).toBeTruthy()
    // the check stands by instead of vanishing
    expect(screen.getByText(t("ed.d.check.wait"))).toBeTruthy()
  })

  it("starting: every device with its stage, and the initialization attempt of the one that retries", async () => {
    vi.mocked(deployStatus).mockResolvedValue(status({ Devices: [{ Name: "r1", Ready: true }, { Name: "srv", Ready: false, Bootstrap: { Phase: "pending", Attempts: 2, Reason: "" } }] }))
    open()
    expect(await screen.findByText(t("ed.d.dev.initializing", { n: 2, max: 3 }))).toBeTruthy()
    expect(screen.getByRole("status", { name: t("ed.d.chip.starting", { ready: 1, total: 3 }) })).toBeTruthy()
    expect(screen.getByText(t("ed.d.dock.elapsed", { time: "00:00" }))).toBeTruthy()
  })

  it("a lab without a VPN gateway has no VPN button, one with a VPN gateway has it before the status arrives", async () => {
    const noGateway = { ...variant, Topology: { ...variant.Topology, Devices: variant.Topology.Devices.filter((entry) => entry.Type === "node") } }
    vi.mocked(getVersion).mockResolvedValue({ Variants: [noGateway], Resources: null } as never)
    vi.mocked(deployStatus).mockResolvedValue(ready({ Gateways: [] }))
    const first = open()
    expect(await screen.findByRole("status", { name: t("ed.d.chip.ready") })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /VPN/ })).toBeNull()
    first.unmount()
    vi.mocked(getVersion).mockResolvedValue({ Variants: [variant], Resources: null } as never)
    vi.mocked(deployStatus).mockResolvedValue(status({ Phase: "Queued", Devices: [], Gateways: [] }))
    open()
    expect(await screen.findByRole("button", { name: t("ed.d.vpn.header.pending") })).toBeTruthy()
  })

  it("ready: chip, VPN icon button without a caption, the participant's answer field", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    expect(await screen.findByRole("status", { name: t("ed.d.chip.ready") })).toBeTruthy()
    const vpn = screen.getByRole("button", { name: t("ed.d.vpn.header.available") })
    expect(vpn.textContent).toBe("")
    expect(vpn.getAttribute("data-vpn")).toBe("available")
    expect(screen.getByRole("textbox")).toBeTruthy()
    // no author-only block in the task: the participant's view has none
    const task = document.getElementById("lab-task")!
    expect(within(task).queryByText(t("ed.d.author.title"))).toBeNull()
  })

  it("answers through the real check and marks the task solved", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(checkDeployFlag).mockResolvedValue({ Correct: true })
    open()
    const input = await screen.findByRole("textbox")
    fireEvent.change(input, { target: { value: "ospf" } })
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.answer.checkNamed", { name: "Протокол" }) }))
    await waitFor(() => expect(checkDeployFlag).toHaveBeenCalledWith("d1", "t1", "ospf"))
    expect(await screen.findByText(new RegExp(t("ed.d.answer.foundText")))).toBeTruthy()
    expect(screen.getByRole("progressbar", { name: t("ed.d.header.progress", { done: 1, total: 2 }) })).toBeTruthy()
  })

  it("a theory task shows its blocks, with no difficulty and nothing to answer", async () => {
    vi.mocked(getVersion).mockResolvedValue({ Variants: [{ ...variant, Tasks: [{ ...variant.Tasks[0], Kind: "theory", Content: [{ Type: "file", FileID: "f1", Name: "capture.pcap" }], Check: {} }, variant.Tasks[1]] }], Resources: null } as never)
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    expect(await screen.findByText("capture.pcap")).toBeTruthy()
    // one task to solve: the theory one is not counted
    expect(screen.getByRole("progressbar", { name: t("ed.d.header.progress", { done: 0, total: 1 }) })).toBeTruthy()
    const task = document.getElementById("lab-task")!
    expect(within(task).queryByRole("textbox")).toBeNull()
    expect(within(task).queryByText(t("ed.d.task.noDescription"))).toBeNull()
    expect(within(task).queryByText(/^admin\.ex\.difficulty|Легка/)).toBeNull()
  })

  it("the module's story opens the first task, as the participant meets it", async () => {
    vi.mocked(getVersion).mockResolvedValue({ Variants: [variant], Resources: null, Narrative: { CoverFileID: null, Story: { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: "Нічна зміна" }] }] } } } } as never)
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    expect(await screen.findByText("Нічна зміна")).toBeTruthy()
  })

  // The run says how a task that is not a typed value is answered; what is right is never in it.
  function openWith(type: "one" | "many" | "match", extra: Record<string, unknown>) {
    const items = (prefix: string, ...texts: string[]) => texts.map((Text, i) => ({ ID: `${prefix}${i + 1}`, Text }))
    const Answer = { Type: type, Options: [], Left: [], Right: [], ...(type === "match" ? { Left: items("l", "SSH", "HTTP"), Right: items("r", "22", "80") } : { Options: items("o", "TCP", "UDP") }), ...extra }
    vi.mocked(listDeploys).mockResolvedValue([{ ...item, Tasks: [{ TaskID: "t1", Name: "Протокол", Answer }] }])
    vi.mocked(getVersion).mockResolvedValue({ Variants: [{ ...variant, Tasks: [{ ...variant.Tasks[0], Check: { Answer: { Type: type } } }, variant.Tasks[1]] }], Resources: null } as never)
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(checkDeployChoice).mockResolvedValue({ Correct: true })
    open()
  }
  const check = () => screen.getByRole("button", { name: t("ed.d.answer.checkNamed", { name: "Протокол" }) })

  it("one option: radio buttons with the run's items, sent as Options", async () => {
    openWith("one", {})
    const udp = await screen.findByRole("radio", { name: "UDP" })
    expect(screen.queryByRole("textbox")).toBeNull()
    expect((check() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole("radio", { name: "TCP" }))
    fireEvent.click(udp)
    fireEvent.click(check())
    await waitFor(() => expect(checkDeployChoice).toHaveBeenCalledWith("d1", "t1", { Options: ["o2"] }))
    expect(await screen.findByText(new RegExp(t("ed.d.answer.foundText")))).toBeTruthy()
  })

  it("many options: checkboxes; a wrong answer says so and stays editable", async () => {
    openWith("many", {})
    fireEvent.click(await screen.findByRole("checkbox", { name: "TCP" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "UDP" }))
    vi.mocked(checkDeployChoice).mockResolvedValue({ Correct: false })
    fireEvent.click(check())
    await waitFor(() => expect(checkDeployChoice).toHaveBeenCalledWith("d1", "t1", { Options: ["o1", "o2"] }))
    expect(await screen.findByRole("alert")).toBeTruthy()
    expect((screen.getByRole("checkbox", { name: "TCP" }) as HTMLInputElement).checked).toBe(true)
  })

  it("matching: a row for each left item; a taken item moves; sent as Matches once every row has its pair", async () => {
    openWith("match", {})
    const pick = async (row: string, option: RegExp) => {
      fireEvent.keyDown(await screen.findByRole("button", { name: t("ed.d.answer.pairFor", { item: row }) }), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitemradio", { name: option }))
    }
    await pick("SSH", /^80/)
    await pick("HTTP", /^80/) // moves 80 from SSH
    expect((check() as HTMLButtonElement).disabled).toBe(true)
    await pick("SSH", /^22/)
    fireEvent.click(check())
    await waitFor(() => expect(checkDeployChoice).toHaveBeenCalledWith("d1", "t1", { Matches: [{ Left: "l1", Right: "r1" }, { Left: "l2", Right: "r2" }] }))
  })

  it("a task waits for its prerequisite and offers the way there", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await screen.findByRole("status", { name: t("ed.d.chip.ready") })
    fireEvent.click(screen.getByRole("button", { name: /Налаштуйте OSPF/ }))
    expect(screen.getByText(t("ed.d.task.locked", { names: "«Протокол»" }))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.task.goTo", { name: "Протокол" }) }))
    expect(screen.getByRole("heading", { level: 2, name: "Протокол" })).toBeTruthy()
  })

  it("ready with a failed initialization: the chip names the device and the row shows the reason from the laboratory", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ Devices: [{ Name: "r1", Ready: true }, { Name: "srv", Ready: true, Bootstrap: { Phase: "failed", Attempts: 3, Reason: "script exited with 1" } }] }))
    open()
    expect(await screen.findByRole("status", { name: t("ed.d.chip.deviceFailed", { devices: "srv" }) })).toBeTruthy()
    // a failed device is open by itself
    expect(screen.getByText(t("ed.d.dev.initFailedReason", { reason: "script exited with 1" }))).toBeTruthy()
    expect(screen.getByText(t("ed.d.dev.initFailedAttempt", { n: 3, max: 3 }))).toBeTruthy()
  })

  it(`deploy failure: the app's error state with the reasons and "Try again", which starts again`, async () => {
    vi.mocked(deployStatus).mockResolvedValue(status({ Phase: "Failed", Devices: [{ Name: "srv", Ready: false, Bootstrap: { Phase: "failed", Attempts: 3, Reason: "script exited with 1" } }] }))
    vi.mocked(deployVariant).mockResolvedValue({ DeployID: "d2", Lab: "" })
    open()
    expect(await screen.findByText(t("ed.d.fail.deploy"))).toBeTruthy()
    expect(screen.getByText(t("ed.d.dev.initFailedReason", { reason: "script exited with 1" }))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("error.load.retry") }))
    await waitFor(() => expect(deployVariant).toHaveBeenCalledWith("ex1", "v1", "var1"))
  })

  it("a start the server refused is the error state with the reason, and the retry starts again", async () => {
    vi.mocked(deployVariant).mockRejectedValueOnce(new Error("no way")).mockResolvedValue({ DeployID: "d2", Lab: "" })
    vi.mocked(deployStatus).mockResolvedValue(status({}))
    open({ deploy: null, version: "v1", variant: "var1", minutes: 120 })
    expect(await screen.findByText(/^Не вдалося запустити тест: /)).toBeTruthy()
    expect(deployVariant).toHaveBeenCalledWith("ex1", "v1", "var1", 120)
    fireEvent.click(screen.getByRole("button", { name: t("error.load.retry") }))
    await waitFor(() => expect(deployVariant).toHaveBeenCalledTimes(2))
  })

  it("time over: says so and only offers to end", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ Expired: true }))
    open()
    expect(await screen.findByText(t("ed.d.expired"))).toBeTruthy()
    expect(screen.getAllByRole("button", { name: t("ed.d.header.end") }).length).toBeGreaterThan(0)
  })

  it("ending asks first (danger), names the operation, then destroys the lab and goes back", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(destroyDeploy).mockResolvedValue(undefined)
    open()
    await screen.findByRole("status", { name: t("ed.d.chip.ready") })
    fireEvent.click(screen.getAllByRole("button", { name: t("ed.d.header.end") })[0])
    expect(destroyDeploy).not.toHaveBeenCalled()
    expect(screen.getByText(t("ed.d.end.title"))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.end.confirm") }))
    await waitFor(() => expect(destroyDeploy).toHaveBeenCalledWith("d1"))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/detail?id=ex1"))
  })

  it("the author's panel names the observation kind of every condition, per device", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready({ StateTasks: [{ TaskID: "t2", Key: "ospf", Mode: "once", Manual: true, Solved: false, SolvedAt: null, FirstSolvedAt: null, Known: true,
      Checks: [{ ID: "ospf:1", Known: true, Passed: false, FirstPassedAt: null, ChangedAt: null, Value: "", Detail: "ospfd is not running" }] }] }))
    open()
    await screen.findByRole("status", { name: t("ed.d.chip.ready") })
    fireEvent.click(screen.getByRole("button", { name: /Налаштуйте OSPF/ }))
    fireEvent.click(screen.getByRole("tab", { name: t("ed.d.dock.tab.author") }))
    const check = document.querySelector('[data-check="ospf:1"]') as HTMLElement
    expect(within(check).getByText(t("ed.d.cond.process"))).toBeTruthy()
    expect(within(check).getByText(t("ed.d.cond.port"))).toBeTruthy()
    expect(within(check).getByText("ospfd is not running")).toBeTruthy()
    expect(within(check).getByText(t("ed.d.author.onDevice", { device: "r1" }))).toBeTruthy()
  })

  it("the console button on a device opens the console panel of that device beside the task", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await screen.findByRole("status", { name: t("ed.d.chip.ready") })
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.dev.openConsoleNamed", { device: "r1" }) }))
    expect(screen.getByTestId("console").textContent).toBe("r1close terminal r1")
  })

  it("a click on a device in the schema opens its row in the device list, a click on a gateway keeps the schema tab", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    open()
    await screen.findByRole("status", { name: t("ed.d.chip.ready") })
    fireEvent.click(screen.getByRole("tab", { name: t("ed.d.dock.tab.schema") }))
    fireEvent.click(screen.getByRole("button", { name: "node g1" }))
    expect(screen.getByRole("tab", { name: t("ed.d.dock.tab.schema") }).getAttribute("aria-selected")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "node d1" }))
    expect(screen.getByRole("tab", { name: t("ed.d.dock.tab.devices") }).getAttribute("aria-selected")).toBe("true")
  })

  it("a ready lab with a declared dossier gets the dossier tab; it is read once the lab is ready", async () => {
    vi.mocked(deployStatus).mockResolvedValue(ready())
    vi.mocked(getDeployDossier).mockResolvedValue({ Declared: true, Links: [{ SerialPort: "serial0", Path: "/dev/ttyCON0", Device: "r1", ConsolePort: "console0", ConsoleKind: "login", Program: "" }],
      Forbidden: [], Credentials: [], Topology: "none", Operates: [] })
    open()
    const tab = await screen.findByRole("tab", { name: t("ed.d.dock.tab.dossier") })
    expect(getDeployDossier).toHaveBeenCalledWith("d1")
    fireEvent.click(tab)
    expect(await screen.findByTestId("dossier")).toHaveTextContent("/dev/ttyCON0")
  })


  it("keeps the schema tab while the lab starts and when the dossier read fails, for a variant with a defender block", async () => {
    vi.mocked(getVersion).mockResolvedValue({ Variants: [{ ...variant, Opponents: [{ Role: "defense", Band: 1, Goal: ["ospf"] }], Defender: { Seat: "r1" } }], Resources: null } as never)
    vi.mocked(deployStatus).mockResolvedValueOnce(status({})).mockResolvedValue(ready())
    vi.mocked(getDeployDossier).mockRejectedValue(new Error("down"))
    // The lab turns ready at the next poll, seconds later: the clock is the test's, so no real timer races a waiting helper.
    vi.useFakeTimers()
    try {
      open()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(screen.getByRole("tab", { name: t("ed.d.dock.tab.schema") })).toBeInTheDocument()
      expect(getDeployDossier).not.toHaveBeenCalled()
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
      expect(getDeployDossier).toHaveBeenCalledWith("d1")
      expect(screen.getByRole("tab", { name: t("ed.d.dock.tab.schema") })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("hides the schema tab from the start when the human attacks (every opponent defends, no defender block)", async () => {
    vi.mocked(getVersion).mockResolvedValue({ Variants: [{ ...variant, Opponents: [{ Role: "defense", Band: 1, Goal: ["ospf"] }] }], Resources: null } as never)
    vi.mocked(deployStatus).mockResolvedValue(status({}))
    open()
    expect(await screen.findByRole("tab", { name: t("ed.d.dock.tab.devices") })).toBeInTheDocument()
    expect(screen.queryByRole("tab", { name: t("ed.d.dock.tab.schema") })).not.toBeInTheDocument()
  })

  describe("windows into the lab", () => {
    const web = { ...variant, Topology: { ...variant.Topology, Devices: [device("d1", "r1"), device("d2", "srv", { Access: [{ Kind: "terminal" }, { Kind: "http", Port: "8080" }] })] } }
    const lab = () => ready({ Gateways: [], Access: [{ Device: "srv", Port: 8080, Protocol: "http", URL: "https://srv.lab.test" }] as never })
    const way = async (kind: "terminal" | "http", name: string) => {
      const button = await screen.findByRole("button", { name: t("ed.d.win.open", { kind: t(`ed.d.win.kind.${kind}`), device: name }) })
      await waitFor(() => expect(button).toBeEnabled())
      return button
    }
    const shown = () => screen.queryAllByTestId("console").map((node) => [node.getAttribute("data-access"), node.textContent?.replace(/close.*/, ""), node.getAttribute("data-port")])

    beforeEach(() => {
      vi.mocked(getVersion).mockResolvedValue({ Variants: [web], Resources: null } as never)
      vi.mocked(deployStatus).mockResolvedValue(lab())
    })

    it("opens and closes a window from the bar, the web page by its port", async () => {
      open()
      fireEvent.click(await way("terminal", "r1"))
      fireEvent.click(await way("http", "srv"))
      expect(shown()).toEqual([["terminal", "r1", "0"], ["http", "srv", "8080"]])
      fireEvent.click(await way("terminal", "r1"))
      fireEvent.click(screen.getByRole("button", { name: "close http srv" }))
      expect(shown()).toEqual([])
    })

    it("opens the console and the web page of a device row as windows, not tabs", async () => {
      const tab = vi.spyOn(window, "open")
      open()
      await screen.findByRole("status", { name: t("ed.d.chip.ready") })
      fireEvent.click(screen.getByRole("button", { name: t("ed.d.dev.openConsoleNamed", { device: "r1" }) }))
      expect(shown()).toEqual([["terminal", "r1", "0"]])
      // The panel gave its room to the window: it is asked back to reach the other row.
      fireEvent.click(screen.getByRole("button", { name: "close terminal r1" }))
      fireEvent.click(screen.getByRole("button", { name: t("ed.d.dev.openWebNamed", { device: "srv" }) }))
      expect(shown()).toEqual([["http", "srv", "8080"]])
      expect(tab).not.toHaveBeenCalled()
      tab.mockRestore()
    })

    it("still opens a link of the task text in a new tab", async () => {
      const task = { ...web.Tasks[0], Description: { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "variable", varName: "site" }] }] } }, Placeholders: [{ Kind: "external.link", Key: "site", DeviceName: "srv" }] }
      vi.mocked(getVersion).mockResolvedValue({ Variants: [{ ...web, Tasks: [task, web.Tasks[1]] }], Resources: null } as never)
      const tab = vi.spyOn(window, "open").mockReturnValue(null)
      open()
      fireEvent.click(await screen.findByRole("link", { name: "https://srv.lab.test" }))
      expect(tab).toHaveBeenCalled()
      expect(shown()).toEqual([])
      tab.mockRestore()
    })

    it("on a narrow screen reaches every way in, also the fifth", async () => {
      window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia
      const names = ["a", "b", "c", "e", "f"]
      vi.mocked(getVersion).mockResolvedValue({ Variants: [{ ...web, Topology: { ...web.Topology, Devices: names.map((name) => device(name, name)) } }], Resources: null } as never)
      vi.mocked(deployStatus).mockResolvedValue(ready({ Gateways: [], Devices: names.map((Name) => ({ Name, Ready: true })) }))
      open()
      for (const name of names) {
        const button = await way("terminal", name)
        fireEvent.click(button)
        expect(button, name).toHaveAttribute("aria-pressed", "true")
      }
    })
  })
})
