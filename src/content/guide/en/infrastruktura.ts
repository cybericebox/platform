// Long-form guide content (English): the infrastructure (lab) of a variant.
import { c, field, fieldTable, fileOnly, items, lines, note, pre, table, terms, ul } from "./_h"

export const html = `
<h2>When a laboratory is needed</h2>
<p>A laboratory is needed when the module cannot be reduced to files and an answer: you need a running service, several machines interacting or a value that lies inside a device.</p>
<p>This page is about the fields of the editor. Who reaches whom and how addresses work is explained in “<a href="/guide/merezha/">Laboratory network</a>”; ready diagrams with files are in “<a href="/guide/pryklady/">Laboratory examples</a>”.</p>
<p>Theory, cryptography, forensics or OSINT with files need none: leave the infrastructure empty.</p>
${ul([
  "All tasks of a variant work in that variant's single laboratory.",
  "A linked variant takes the diagram from the main one and may change only the device images.",
])}
${note("note", "<strong>Limits of a laboratory.</strong> Devices see only their own laboratory; the way to the internet is possible only through an “Internet gateway”, if there is one. Devices are real containers (linux/amd64) or virtual machines, not emulation. A switch and a hub are unmanaged and have no settings.")}
<h2>Subsections</h2>
<p>This is the <strong>Infrastructure</strong> tab. In the file it is the ${c("topology")} section.</p>
${table(["Subsection", "What is in it"], [
  [field("Diagram"), "A drawing of how devices are connected. Double-click a device to set it up. A right click gives the menu “Configure”, “Connect”, “Delete”. Above the diagram is the sum of the laboratory resources. Nodes can be dragged; the diagram can be expanded to full screen."],
  [field("Devices"), "All devices as a table: image, connections, related tasks, access. The “Add” menu (host, switch, hub, gateways), and “Show on diagram” in a row."],
  [field("Connections"), "Every cable separately: “First endpoint”, “Second endpoint”. The “Add” menu has “Add connection” and “Console cable”."],
  [field("Variables"), "Variables of the diagram. The “Add variable” button. A row is opened with the arrow and only then edited."],
])}
<p>A click on a node of the diagram opens a side panel.</p>
${terms([
  ["Summary", "Read-only: image, profile, resources, interfaces, initialization, service, access, related tasks. A summary row opens the setup at the matching section."],
  ["Bottom of the panel", "“Configure” and the bin “Delete” (with a confirmation)."],
  ["Deleting a device", "Also removes its connections. State conditions that looked at it will have to be chosen again."],
])}
<h2>Kinds of nodes</h2>
${table(["Node", "What it is"], [
  ["Host (node)", `Runs an image. Details: “<a href="/guide/prystroi/">Device setup</a>”.`],
  ["Switch", "Unmanaged. No settings: connection ports are created by themselves."],
  ["Hub", "Network hub. No settings. Every connection takes an automatic virtual port in a shared segment."],
  ["VPN gateway", "The participant's way over the network: the VPN leads into the network of this gateway. Without a VPN gateway the participant reaches devices only through the browser. An address “from a gateway” can be taken only by an interface in that gateway's network."],
  ["Internet gateway", 'The way to the internet for the connected segment, but not a full one: <a href="/guide/merezha/#internet">what gets through</a>.'],
])}
<h2>Gateways: VPN and Internet</h2>
<p>A gateway is a device of the diagram of a special kind: ${c("type: vpn_gateway")} or ${c("type: internet_gateway")}.</p>
${ul([
  "There may be several gateways, but no more than the platform allows (the limit is shown in the “Add” menu when it is reached).",
  "Every network may have only one gateway.",
  "A laboratory without gateways is also allowed.",
  `A gateway has one port ${c("eth0")}, used in one connection.`,
  "Interfaces, an image and other node settings on a gateway are an error.",
])}
${note("warn", "<strong>A gateway has one port: one connection.</strong> Two devices plugged straight into the eth0 of a gateway are an error. With several devices in the perimeter put a switch between the gateway and them: <a href=\"/guide/pryklady/#three-networks\">An example with two devices in the perimeter</a>.")}
${pre(`vpn-1.eth0 ── sw1 ──┬── web.eth0
                   └── jump.eth0`)}
${pre(`devices:
  - {name: vpn-1, type: vpn_gateway}
  - {name: sw1, type: unmanaged-switch}
  # web, jump ...
connections:
  - endpoints: [{kind: device, device: vpn-1, interface: eth0}, {kind: device, device: sw1, interface: GigabitEthernet0/1}]
  - endpoints: [{kind: device, device: web, interface: eth0}, {kind: device, device: sw1, interface: GigabitEthernet0/2}]
  - endpoints: [{kind: device, device: jump, interface: eth0}, {kind: device, device: sw1, interface: GigabitEthernet0/3}]`)}
${fieldTable([
  [field("Name"), c("devices[].name"), "The name of the gateway on the diagram and in references to it: addresses, default gateways and interface routes, task placeholders.", lines("Lower case Latin letters, digits, hyphens; does not repeat names of other devices.", "vpn-1, vpn-2, internet-1 by default.", "Renaming updates all references to the gateway.")],
  [field("DHCP server"), c("devices[].dhcp"), "The gateway gives IP, mask and gateway to interfaces in DHCP mode. When off, addresses are set by hand.", "On by default for a new gateway."],
  [field("DHCP address ranges", "“Add range”"), c("devices[].dhcp_ranges"), "DHCP gives addresses only from the listed ranges. The bounds are host numbers in a /24 subnet.", lines("2–254.", "The start is not greater than the end, ranges do not overlap.", "If DHCP is on, at least one is needed.")],
  [field("DNS server", "Internet gateway"), c("devices[].dns"), "The IPv4 address of a DNS that the gateway's DHCP passes to clients of the segment.", "Empty means no DNS is passed. Requests to port 53 that go through this gateway are served by the gateway itself."],
  [field("Allow reverse connections", "VPN gateway"), c("devices[].reverse_connections"), "Whether devices of the laboratory may start connections to the participant's computer themselves.", lines("Off by default: devices only answer connections the participant started.", "Only for a VPN gateway; on an Internet gateway the key is an error.")],
])}
<p>The address, default gateway, destination and next hop of an interface route can be taken from a gateway network: “from a gateway” and the name of the gateway.</p>
<p>If the gateway is deleted, such references are cleared. Task placeholders that named it stay without a gateway and show an error next to the choice.</p>
<h3>When to turn on “Allow reverse connections”</h3>
<p>Turn it on only when the solution needs the laboratory to call the participant itself.</p>
${terms([
  ["Needed", "A reverse shell; a callback (blind SSRF, XXE, SQL injection exfiltrating to the attacker's listener); a payload the target downloads from the participant's computer."],
  ["Not needed", "A connection the participant starts to a device: a bind shell, a web shell, an ordinary login."],
])}
<p>The switch does not affect connections from the participant to devices or between devices of the laboratory.</p>
${note("warn", "<strong>Without the switch the module cannot be solved.</strong> This happens if the solution needs a callback and the switch is off.")}
<p>The test screen and the stands page show what is in force: “Forbidden”, “Allowed” or “Not enforced: the laboratory does not confirm the ban” (connections are possible then, and this is a warning).</p>
<h2>Connections</h2>
${fieldTable([
  [field("Connection", "“Connections” → “Add connection”; “Connect” on the diagram"), c("topology.connections[].endpoints"), "A cable between two ends: a device interface or a gateway port.", "Exactly two ends."],
  [field("First endpoint, Second endpoint", "Lists in the connections table"), `${c("endpoints[].kind")}, ${c("device")}, ${c("interface")}`, "A device with an interface, or a gateway (its only port eth0).", lines(`${c("kind")}: always ${c("device")}; a gateway is a device.`, "Two gateways in one network are an error: a network has one gateway.", "A node interface and a gateway port are used in one connection only.")],
  [fileOnly, c("topology.visual_render"), "The picture of the diagram: icons, places and labels.", "Optional, everything by names: see below."],
])}
${terms([
  ["Console cable", lines("Connects a serial port of one device with a console port of another (ports are set in the device, the “<a href=\"/guide/prystroi/#ports\">Ports</a>” section).", "It is outside the networks of the laboratory and does not go through a switch or a hub.", `In the file it is a connection with ${c("kind: console")}.`, "Up to 64 such cables.")],
])}
<p>A sample diagram:</p>
${pre(`login ──── VPN ──── [switch] ──┬── web.eth0
                              └── db.eth0
Internet ── [hub] ──────────┬── web.eth1
                            └── db.eth1`)}
<p>Ready diagrams with explanations and files are on the “<a href="/guide/pryklady/">Laboratory examples</a>” page.</p>
<h3 id="layout">The picture of the diagram in the file</h3>
<p>The key ${c("topology.visual_render")} is optional: without it the editor arranges the devices itself. Write it by hand only when the diagram must look a particular way.</p>
${pre(`visual_render:
  icons: {db: database}
  positions:
    web: {x: 0.35, y: 0.65}
    db: {x: 0.65, y: 0.65}`)}
${ul([
  `${c("icons")}: the icon of a node; ${c("positions")}: the place, fractions of the canvas from 0 to 1.`,
  `There are also ${c("label_offsets")}, ${c("port_label_offsets")} and ${c("canvas")}.`,
  "On an update without the key the stored picture stays, an empty object {} clears it. An unknown name gives a warning.",
])}
<h2>Diagram variables</h2>
<p>A variable is a value, one for the whole infrastructure of a variant.</p>
${ul([
  `It is inserted into device fields (environment variables, file content, script) and into the expectations of state conditions: with the “Insert a value” button or by writing ${c("{{var.<name>}}")}.`,
  "Renaming a variable updates all places.",
  "Variables of one device are its “Environment variables”.",
])}
${fieldTable([
  [field("Name", "“Variables” → “Add variable”"), c("topology.variables[].name"), "The name of a diagram variable.", "Lower case Latin letters, digits, “_”; starts with a letter; up to 32 characters; unique. No more than 64 variables."],
  [field("Kind", "“Fixed” / “Random by pattern”"), `${c("value")} or ${c("template")}`, items("Where the value comes from:", "“Fixed”: the same for all participants", "“Random by pattern”: new for every laboratory instance"), "Exactly one of the two. A value is up to 1024 bytes."],
  [field("Used in", "Table column"), fileOnly, "Devices and tasks that refer to the variable.", "Deleting a variable in use leaves the reference as an error until it is fixed."],
])}
${terms([
  ["Showing values", "Hidden with dots in the table; the eye button shows them."],
  ["Random at an event", "Created once for a team's laboratory and stays the same when the laboratory is rebuilt or reset."],
  ["Test laboratory", "Values are not kept between runs."],
])}
<h3>All placeholders</h3>
${table(["Notation in the file", "What it is", "Where it works"], [
  [c("{{task.<key>}}"), "The assigned answer of a task. In the editor it is “Answer to …” with the task name.", "Initialization and environment variables of a device; expectations of state conditions"],
  [c("{{var.<name>}}"), "A diagram variable.", "The same"],
  [c("{{<placeholder key>}}"), "A task placeholder (address, subnet, link).", "Task description"],
])}
<p>An unresolved reference is an error naming the field. Two literal curly braces are written as ${c("\\{{")}.</p>
${note("note", "<strong>Shared values are better kept in diagram variables.</strong> An environment variable of a device is always visible to a participant inside the device (see “<a href=\"/guide/prystroi/\">Device setup</a>”).")}
<h2>Laboratory readiness</h2>
<p>A laboratory is ready when all its devices are ready. The readiness conditions of a device add up rather than replace each other; they are described on the “<a href="/guide/prystroi/">Device setup</a>” page. The order in which devices start relative to each other is <a href="/guide/merezha/#start">not guaranteed</a>.</p>
`
export const lead = "The laboratory of a variant: diagram, devices, connections, variables and gateways."
