// Long-form guide content (English): settings of one device.
import { c, field, fieldTable, items, lines, note, ol, pre, table, ul } from "./_h"

export const html = `
<p><strong>What it is.</strong> Device settings open in a large window titled “Device setup · name”: double-click a node on the diagram, choose “Configure” in the node's menu or click a summary row. The sections are on the left: <strong>Basic</strong> · <strong>Network</strong> · <strong>Ports</strong> · <strong>Initialization</strong> · <strong>Service</strong> · <strong>Access</strong>. In a linked variant the window lets you change only the image.</p>
<p>The settings apply to a node (a device with an image). A switch and a hub have no settings.</p>
${table(["Section", "What for"], [
  [field("Basic"), "Name, image, launch profile, resource size, security profile."],
  [field("Network"), "Interfaces: name, addressing, address, gateway, routes."],
  [field("Ports"), "Console and serial ports. A virtual machine has none."],
  [field("Initialization"), "What is put on a clean device before the service starts: files, then a script."],
  [field("Service"), "Service command, environment variables, keeping state, own readiness signal."],
  [field("Access"), "How the participant reaches the device in the browser without VPN: web access and terminal, and the screen for a virtual machine."],
])}
<h2>Basic</h2>
${fieldTable([
  [field("Name", "Basic"), c("devices[].name"), "The name that is part of the laboratory address. The device is referred to by name (conditions, connections).", lines("Unique in the variant.", "For a node: lower case Latin letters, digits, hyphens; up to 35 characters.")],
  [field("Image", "Basic; one full-width field, upload by the icon inside it"), c("devices[].image"), "The image the device starts from: a registry reference or a file. Details: “<a href=\"/guide/obrazy/\">Images</a>”.", `A reference or ${c("{file: images/web.tar}")}.`],
  [field("Launch profile", "Basic"), c("devices[].profile"), "How the device is run.", lines("“Container”: an ordinary application.", "“MicroVM (Kata Containers)”: a separate kernel, full isolation.", "“Virtual machine”: its own system from a disk, Linux or Windows. See <a href=\"/guide/prystroi/#vm\">below</a>.", "The platform sets which profiles are available: unavailable ones are disabled.")],
  [field("Resource size", "Basic"), c("devices[].resource_preset"), lines("How many processors and how much memory the device gets.", "The panel shows what each size gives and marks those that need approval. The sum over all devices is shown above the diagram."), lines("The set of sizes and what each gives is defined by the platform; do not rely on fixed names or numbers.", "A size above the limit without approval can be saved, but the module cannot be published until the elevation is approved. The “Request elevation” button sends a request to the platform administrator.")],
  [field("Security profile", "Basic"), c("devices[].security_preset"), "The set of rights of the container.", items("Values:", "“Standard”: ordinary rights and process debugging", "“Extended”: adds network administration (NET_RAW, NET_ADMIN) and /dev/net/tun; routers need it")],
  [field("Icon on the schema", "Basic"), c("visual_render"), "How the device looks on the schema. It does not affect the lab.", lines("Icons are grouped: network, servers, workplaces, security, industrial and IoT. There is a search by name.", "Default: server. It is saved in the module and travels with the archive; do not write it by hand.")],
])}
<h2 id="vm">Virtual machine</h2>
<p>It is a full machine with its own system. It works only where the platform supports it: if the profile is switched off, the reason is written next to it.</p>
${fieldTable([
  [field("Operating system", "Basic"), c("devices[].system"), "The system on the disk image.", `${c("linux")} (default) or ${c("windows")}.`],
  [field("Image", "Basic"), c("devices[].image"), "The disk of the machine, packed into an image. An ordinary application image does not fit. See “<a href=\"/guide/obrazy/#vm-disk\">Images</a>”.", "Required."],
  [field("Disk, GiB", "Basic"), c("devices[].vm.disk_size_gib"), "The size of the machine's disk.", "1–1024; empty means 20."],
  [field("Firmware", "Basic → “Advanced”"), c("devices[].vm.firmware"), "Must match the image.", `${c("bios")} (default) or ${c("uefi")}.`],
  [field("Resource size", "Basic"), c("devices[].resource_preset"), "Machines have their own sizes. The platform sets the list.", lines(`By default: “Small” 1 CPU and 2 GiB (${c("vm-small")}), “Medium” 2 and 4 (${c("vm-medium")}, the default), “Large” 4 and 8 (${c("vm-large")}).`, `“Maximum” 8 and 16 (${c("vm-max")}) needs an approved elevation.`)],
  [field("Screen", "Access; switch"), c("access: {kind: vnc}"), "The participant sees the machine's screen in the browser and controls it.", "No port."],
  [field("Clipboard", "Access; switch"), c("devices[].vm.clipboard_agent"), "Copying text between the browser and the machine. For this the platform installs a program in the guest system at the first start.", "Off by default. Do not switch it on if the task must not change the system."],
])}
<h3>What a machine does not have</h3>
${ul([
  "A terminal in the browser and web access. The participant reaches its services over VPN or from other devices of the lab.",
  "A service command, a ready signal, kept state and a security profile.",
  "State checks: in a task with such a machine check an answer.",
  "More than 8 interfaces.",
])}
<h3>What the guest system needs</h3>
${table(["System", "What is delivered", "What the image must have"], [
  ["Linux", lines("The machine name and the interface addresses.", "Variables, into the file " + c("/etc/cybericebox/device.env") + ".", "Initialization files and the script; the script runs once."), lines("cloud-init with the NoCloud source.", "The platform's guest agent.")],
  ["Windows", lines("The machine name and the interface addresses.", "Variables, files and the script are <strong>not delivered</strong>."), lines("cloudbase-init.", "The platform's guest agent.")],
])}
${note("warn", "<strong>A flag in Windows can only be static.</strong> A random or team flag cannot be delivered there: write the flag into the image and give it as one value. Publishing refuses a Windows machine with variables or a script.")}
<p>An image without cloud-init simply does not receive what the platform delivers: the machine starts as it was built. The platform administrator provides the guest agent files.</p>
<h2>Network</h2>
<p>Interfaces appear together with connections. A closed row is a summary: name, addressing in words with the address, gateway, number of routes and what it is connected to. To change it, expand the row; only one is open at a time. The “Add interface” button adds an interface without a connection.</p>
${fieldTable([
  [field("Interface name", "Network"), c("devices[].interfaces[].name"), "The name by which the interface is chosen in a connection (eth0).", "Latin letters, digits and . _ -; up to 15 characters; unique on the device."],
  [field("Addressing", "Network"), c("interfaces[].ip.type"), "How the interface gets its IP address.", items("Values:", `“Static” (${c("static")}): one permanent address, with a gateway and routes if needed`, `“DHCP in the image” (${c("dhcp")}): a DHCP client inside the image takes the address`, `“DHCP from the platform” (${c("dhcp-preset")}): the platform configures the interface before the image starts`, `“No IP” (${c("none")}): an interface without an address; the participant can configure it`)],
  [field("IP address source", "For “Static”"), c("ip.addresses / ip.address_ref"), "“Manual” (an address in CIDR: 10.0.0.2/24) or from a laboratory gateway network: “from a gateway” and the gateway name plus “Host number in subnet”.", "Host number 2–254. The gateway must be in the laboratory."],
  [field("Gateway", "For “Static”"), c("ip.gateway / ip.gateway_ref"), "The default gateway for traffic beyond the subnet.", "Optional. For a gateway network: host 1–254."],
  [field("Static routes", "For “Static”; “Add route”"), c("ip.routes[]"), `“Destination network” (CIDR or a gateway network) and “Via IP” (the address of the next hop of the same IP version, or a host of a gateway network).`, "Optional."],
  [field("MAC address", "The last optional field"), c("interfaces[].mac"), "The hardware address.", "Empty: the laboratory assigns it."],
])}
<p>A network the participant has to configure themselves is written as “No IP” interfaces. The result is checked with state conditions (see “<a href="/guide/stan/">State check</a>”).</p>
<h2 id="ports">Ports</h2>
${fieldTable([
  [field("Console ports", "Ports; “Add a console port”"), c("devices[].console_ports[]"), "Lines this device is managed from.", items("“What answers on the port”:", "“Program”: the platform runs a command, /bin/login as root by default", "“Native console: stdio”: the input and output of the device service, on one port only", "“Native console: TCP”: a TCP port on the device loopback", "Names console0…console99 or aux0…aux99, up to 4 ports.")],
  [field("Serial ports", "Ports; “Add a serial port”"), c("devices[].serial_ports[]"), "Other devices are managed from here: the port is opened in the terminal of this device.", lines("Names serial0…serial99, up to 16 ports.", `The default path is ${c("/dev/ttyCON<n>")}.`)],
])}
<p>Ports are connected with a console cable on the diagram. “Kernel log” on a console port is available only for the “MicroVM” profile.</p>
<h2>Initialization</h2>
<p>Everything that happens to a clean device before the service starts. The order: <strong>files</strong>, then the <strong>script</strong>, then the service command. Initialization runs as <strong>root</strong> and only on a clean file system: on the first start and on a reset, but not after a saved state is restored.</p>
${fieldTable([
  [field("Files", "Initialization; “Add files”"), c("bootstrap.files[]"), "Files written to the device without any script.", lines("Up to 32 files.", "A file up to 256 KiB; all files and the script of a device together up to 512 KiB.", "Text in the field up to 64 KiB.")],
  [field("Path on the device", "File"), c("files[].path"), "The full path the file is written to. Absolute, unique.", "Required."],
  [field("File content", "File: “Text” or “File”"), `${c("files[].content")} or ${c("files[].source")}`, items("Where the content comes from:", "“Text”: you type or paste it", `“File”: an uploaded file; in the module file it is the path to a file in the archive (${c("source: files/config.yaml")})`), "Exactly one of the two."],
  [field("File owner, file group, permissions", "File"), `${c("owner")}, ${c("group")}, ${c("mode")}`, "Owner, group and permissions (octal: 0400).", "Optional."],
  [field("Script", "Initialization"), c("bootstrap.script"), "Setup commands run as root.", "Up to 64 KiB."],
  [field("Interpreter", "Initialization"), c("bootstrap.interpreter"), "What runs the script.", `${c("/bin/sh")} by default.`],
  [field("Time limit", "Initialization"), c("bootstrap.timeout"), "The longest initialization may run. Format: 60s.", "From 1s to 10m."],
])}
${ul([
  "Success is exit code 0 of the script. The script does not report readiness: the service does.",
  "After three failed attempts the device is marked “Initialization failed”. In a test you see which attempt it was (“attempt N of 3”).",
  "Configuration only: no downloads from the network and no package installation.",
  "Files and the script are delivered separately and are never stored in the device. Put what the participant must not see into the image, not into initialization.",
])}
<p>The answer of a task is passed here as an ordinary placeholder: the “Insert a value” button adds “Answer to …” with the task name (${c("{{task.<key>}}")} in the file), a diagram variable is added as ${c("{{var.<name>}}")}. There is no separate “pass the flag” mechanism.</p>
${pre(`bootstrap:
  files:
    - {path: /srv/secret/flag.txt, content: "{{task.secret}}", owner: www-data, mode: "0400"}
  script: |
    echo "admin:{{var.admin_password}}" > /etc/app/users`)}
<h2>Service</h2>
${fieldTable([
  [field("Service command", "Service"), `${c("devices[].command")}, ${c("args")}`, lines("The command that starts the service. By default it is taken from the image (shown as coming from the image); “Own command” replaces it, “Arguments” are added.", "If a device has initialization or an own command, a service command is needed. The image provides it; if the image does not know it, give your own, otherwise the start is rejected with the name of the device."), "Up to 32 command items and 64 arguments."],
  [field("Environment variables", "Service; “Add variable”; “Import .env”"), c("bootstrap.env[]"), lines("Variables of the service process.", "They can be imported from a .env file with the button or by dragging the file onto the block."), lines("Up to 64. Name: letters, digits, “_”, not starting with a digit. A value up to 4096 bytes.", "May contain placeholders.")],
  [field("Secret variable", "Switch next to the variable"), c("env[].secret"), "The value is stored encrypted and is never shown to anyone again, not even to other authors of the module. Use: a licence key the author types once.", lines("A saved secret is shown as “Value is stored”; “Replace the value” opens a new field, an empty field keeps the current one.", "A participant inside the device still sees it.")],
  [field("Keep state after a restart", "Service; the “Save delay” field appears under the switch"), c("persistence.enabled"), "The file system survives an unplanned restart. The /tmp directory is not kept.", lines("Off by default.", "For a container only: a MicroVM has no such switch.", `The delay is ${c("persistence.debounce")}: from 1s to 24h; only in the file and in this field.`)],
  [field("Own readiness signal", "Service"), c("wait_ready_file"), `The service reports itself that it is ready: it creates the file ${c("/run/ready")}.`, "Off by default."],
])}
${note("warn", "<strong>A participant always sees environment variable values inside the device, and no script can hide them.</strong> A value written by a file or an initialization script stays only where it was put. So keep in variables only what the participant may know, and pass the answer with a file or a script.")}
<h3>When a device is ready</h3>
<p>Readiness conditions <strong>add up</strong>; they are not alternatives. A device is ready when everything that applies to it is done:</p>
${ol([
  "initialization finished successfully (if there are files or a script);",
  "the port of the “Web access” entry responds (checked from inside the device; any HTTP response counts, whatever the code);",
  `the file ${c("/run/ready")} exists (if “Own readiness signal” is on).`,
])}
<p>A device without any such condition is ready as soon as it has started. A “Browser terminal” entry adds no conditions.</p>
<h2>Access</h2>
<p>How the participant reaches the device in the browser, without VPN. It is a list of entries, at most one of each kind per device. If an entry exists, the kind is on. A laboratory has two entrances: VPN and web; everything the browser does with a device goes through the web one.</p>
${fieldTable([
  [field("Web access", "Access; switch"), `${c("access: {kind: http, port, protocol}")}`, "Publishes the port of the device's web service as a laboratory link. The port is part of the readiness conditions.", lines("“Port” 1–65535.", `“Protocol”: ${c("http")} or ${c("https")}; ${c("http")} by default.`)],
  [field("Browser terminal", "Access; switch"), `${c("access: {kind: terminal, command, user}")}`, `The command line of the device on the laboratory page. Fields “Command” (${c("/bin/sh")} by default) and “User” (empty means the user of the image; if the image names none, root).`, "If the image has no shell, the terminal does not open and shows an error, so check it in a test."],
  [field("Screen", "Access; virtual machine only"), c("kind: vnc"), "The machine's screen in the browser. See <a href=\"/guide/prystroi/#vm\">Virtual machine</a>.", "No port. Other kinds of access are forbidden for a machine."],
  [field("RDP", "Access"), c("kind: rdp"), "Reserved: saved, but not started.", "Do not use it."],
])}
${ul([
  "Everyone who has the right to use a laboratory can use every enabled kind of access of any of its devices. There are no separate rights per device.",
  "An enabled kind can be inserted into a task description as a link: the “External link to a device” placeholder with the kind of access chosen.",
  "The console is a capability of the cluster and the module. At events it is off by default, and the console is not meant for event modules: a participant with a shell can do what the module wants them to earn in another way. The console is needed for the Academy and the author's test laboratory.",
  "In the console you can only copy and paste text. Files get onto a device from the image, from initialization or through the VPN.",
])}
`
export const lead = "Every section of the device setup window: what it is for, what to set and what the participant sees."
