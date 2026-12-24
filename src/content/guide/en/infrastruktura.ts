// Long-form guide content (English): the infrastructure (lab) of a variant.
import { c, field, fieldTable, fileOnly, items, lines, note, pre, table } from "./_h"

export const html = `
<p><strong>What it is.</strong> The infrastructure is the laboratory of a variant: devices, the connections between them, variables and gateways. It is the <strong>Infrastructure</strong> tab with the <strong>Diagram</strong>, <strong>Devices</strong>, <strong>Connections</strong> and <strong>Variables</strong> subsections. In the file it is the ${c("topology")} section. All tasks of a variant work in that variant's single laboratory. A linked variant takes the diagram from the main one and may change only the device images.</p>
<h2>When a laboratory is needed</h2>
<p>A laboratory is needed when the module cannot be reduced to files and an answer: you need a running service, several machines interacting or a value that lies inside a device. Theory, cryptography, forensics or OSINT with files need no laboratory: leave the infrastructure empty.</p>
${note("note", "<strong>Limits of a laboratory.</strong> Devices see only their own laboratory; the way out is possible only through an “Internet gateway”, if the laboratory has one. Devices are real containers (linux/amd64), not emulation. A switch and a hub are unmanaged and have no settings.")}
<h2>Subsections</h2>
${table(["Subsection", "What is in it"], [
  [field("Diagram"), "A drawing of how devices are connected. Double-click a device to set it up. A right click gives the menu “Configure”, “Connect”, “Delete”. Above the diagram is the sum of the laboratory resources. Nodes can be dragged; the diagram can be expanded to full screen."],
  [field("Devices"), "All devices as a table: image, connections, related tasks, access. The “Add” menu (host, switch, hub, gateways), and “Show on diagram” in a row."],
  [field("Connections"), "Every cable separately: “First endpoint”, “Second endpoint”. The “Add” menu has “Add connection” and “Console cable”."],
  [field("Variables"), "Variables of the diagram. The “Add variable” button. A row is opened with the arrow and only then edited."],
])}
<p>A click on a node of the diagram opens a side panel: a short read-only summary (image, profile, resources, interfaces, initialization, service, access, related tasks). A summary row opens the setup at the matching section. At the bottom of the panel are “Configure” and the bin “Delete” (with a confirmation). Deleting a device also removes its connections; state conditions that looked at it will have to be chosen again.</p>
<h2>Kinds of nodes</h2>
${table(["Node", "What it is"], [
  ["Host (node)", `Runs an image. Details: “<a href="/guide/prystroi/">Device setup</a>”.`],
  ["Switch", "Unmanaged. No settings: connection ports are created by themselves."],
  ["Hub", "Network hub. No settings. Every connection takes an automatic virtual port in a shared segment."],
  ["VPN gateway", "The participant's way into the laboratory. Without a connection to it the laboratory is unreachable, and an address from this gateway is not available."],
  ["Internet gateway", "The way out of the laboratory to the internet for the connected segment."],
])}
<h2>Gateways: VPN and Internet</h2>
<p>A gateway is a device of the diagram of a special kind: ${c("type: vpn_gateway")} or ${c("type: internet_gateway")}. There may be several gateways, but no more than the platform allows (the limit is shown in the “Add” menu when it is reached). Every network may have only one gateway. A laboratory without gateways is also allowed. A gateway has one port ${c("eth0")}, used in one connection. Interfaces, an image and other node settings on a gateway are an error.</p>
${fieldTable([
  [field("Name", "Gateway setup"), c("devices[].name"), "The name of the gateway on the diagram and in references to it: addresses, default gateways and interface routes, task placeholders.", lines("Lower case Latin letters, digits, hyphens; does not repeat names of other devices.", "vpn-1, vpn-2, internet-1 by default.", "Renaming updates all references to the gateway.")],
  [field("DHCP server", "Gateway setup"), c("devices[].dhcp"), "The gateway gives IP, mask and gateway to interfaces in DHCP mode. When off, addresses are set by hand.", "On by default for a new gateway."],
  [field("DHCP address ranges", "Gateway setup; “Add range”"), c("devices[].dhcp_ranges"), "DHCP gives addresses only from the listed ranges. The bounds are host numbers in a /24 subnet.", lines("2–254.", "The start is not greater than the end, ranges do not overlap.", "If DHCP is on, at least one is needed.")],
  [field("DNS server", "Internet gateway"), c("devices[].dns"), "The IPv4 address of a DNS that the gateway's DHCP passes to clients of the segment.", "Empty means no DNS is passed."],
  [field("Allow reverse connections", "VPN gateway"), c("devices[].reverse_connections"), "Whether devices of the laboratory may start connections to the participant's computer themselves.", lines("Off by default: devices only answer connections the participant started.", "Only for a VPN gateway; on an Internet gateway the key is an error.")],
])}
<p>The address, default gateway, destination and next hop of an interface route can be taken from a gateway network: “from a gateway” and the name of the gateway. If the gateway is deleted, such references are cleared, while task placeholders that named it stay without a gateway and show an error next to the choice.</p>
<h3>When to turn on “Allow reverse connections”</h3>
<p>Turn it on only when the solution needs the laboratory to call the participant itself: a reverse shell, a callback (blind SSRF, XXE, SQL injection exfiltrating to the attacker's listener), a payload the target downloads from the participant's computer. A connection the participant starts to a device does not need it: a bind shell, a web shell, an ordinary login. The switch does not affect connections from the participant to devices or between devices of the laboratory. If the solution needs a callback and the switch is off, the module cannot be solved.</p>
<p>The test screen and the stands page show what is in force: “Forbidden”, “Allowed” or “Not enforced: the laboratory does not confirm the ban” (connections are possible then, and this is a warning).</p>
<h2>Connections</h2>
${fieldTable([
  [field("Connection", "“Connections” → “Add connection”; “Connect” on the diagram"), c("topology.connections[].endpoints"), "A cable between two ends: a device interface or a gateway port.", "Exactly two ends."],
  [field("First endpoint, Second endpoint", "Lists in the connections table"), `${c("endpoints[].kind")}, ${c("device")}, ${c("interface")}`, "A device with an interface, or a gateway (its only port eth0).", lines(`${c("kind")}: always ${c("device")}; a gateway is a device.`, "Two gateways in one network are an error: a network has one gateway.", "A node interface and a gateway port are used in one connection only.")],
  [fileOnly, c("topology.visual_render"), "Positions of the nodes on the diagram.", "An internal object of the editor; import does not check it."],
])}
<p><strong>A console cable</strong> connects a serial port of one device with a console port of another (ports are set in the device, the “<a href="/guide/prystroi/#ports">Ports</a>” section). It is outside the networks of the laboratory and does not go through a switch or a hub. In the file it is a connection with ${c("kind: console")}. Up to 64 such cables.</p>
<p>A sample diagram:</p>
${pre(`login ──── VPN ──── [switch] ──┬── web.eth0
                              └── db.eth0
Internet ── [hub] ──────────┬── web.eth1
                            └── db.eth1`)}
<h2>Diagram variables</h2>
<p>A variable is a value, one for the whole infrastructure of a variant. It is inserted into device fields (environment variables, file content, script) and into the expectations of state conditions with the “Insert a value” button or by writing ${c("{{var.<name>}}")}. Renaming a variable updates all places. Variables of one device are its “Environment variables”.</p>
${fieldTable([
  [field("Name", "“Variables” → “Add variable”"), c("topology.variables[].name"), "The name of a diagram variable.", "Lower case Latin letters, digits, “_”; starts with a letter; up to 32 characters; unique. No more than 64 variables."],
  [field("Kind", "“Fixed” / “Random by pattern”"), `${c("value")} or ${c("template")}`, items("Where the value comes from:", "“Fixed”: the same for all participants", "“Random by pattern”: new for every laboratory instance"), "Exactly one of the two. A value is up to 1024 bytes."],
  [field("Used in", "Table column"), fileOnly, "Devices and tasks that refer to the variable.", "Deleting a variable in use leaves the reference as an error until it is fixed."],
])}
<p>Variable values in the table are hidden with dots; the eye button shows them. A random variable is created once for a team's laboratory at an event and stays the same when the laboratory is rebuilt or reset. In a test laboratory values are not kept between runs.</p>
<h3>All placeholders</h3>
${table(["Notation in the file", "What it is", "Where it works"], [
  [c("{{task.<key>}}"), "The assigned answer of a task. In the editor it is “Answer to …” with the task name.", "Initialization and environment variables of a device; expectations of state conditions"],
  [c("{{var.<name>}}"), "A diagram variable.", "The same"],
  [c("{{<placeholder key>}}"), "A task placeholder (address, subnet, link).", "Task description"],
])}
<p>An unresolved reference is an error naming the field. Two literal curly braces are written as ${c("\\{{")}.</p>
${note("note", "<strong>Shared values are better kept in diagram variables.</strong> An environment variable of a device is always visible to a participant inside the device (see “<a href=\"/guide/prystroi/\">Device setup</a>”).")}
<h2>Laboratory readiness</h2>
<p>A laboratory is ready when all its devices are ready. The readiness conditions of a device add up rather than replace each other; they are described on the “<a href="/guide/prystroi/">Device setup</a>” page.</p>
`
export const lead = "The laboratory of a variant: diagram, devices, connections, variables and gateways."
