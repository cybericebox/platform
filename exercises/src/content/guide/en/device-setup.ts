// Long-form guide content (English): settings of one device.
import { c, field, fieldTable, items, lines, note, ol, pre, stages, table, terms, ul } from "./_h"

export const html = `
<p>The “Device setup · name” window opens like this:</p>
${ul([
  "double-click a node on the diagram;",
  "or choose “Configure” in the node's menu;",
  "or click a summary row.",
])}
<p>Its sections, listed in the table, are on the left. The settings apply to a node (a device with an image); a switch and a hub have none.</p>
<p>In a linked variant the window lets you change only the image.</p>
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
  [field("Name"), c("devices[].name"), "The name that is part of the laboratory address. The device is referred to by name (conditions, connections).", lines("Unique in the variant.", "For a node: lower case Latin letters, digits, hyphens; up to 35 characters.")],
  [field("Image", "One full-width field, upload by the icon inside it"), c("devices[].image"), "The image the device starts from: a registry reference or a file. Details: “<a href=\"/guide/images/\">Images</a>”.", `A reference or ${c("{file: images/web.tar}")}.`],
  [field("Launch profile"), c("devices[].profile"), "How the device is run.", lines("“Container”: an ordinary application.", "“MicroVM (Kata Containers)”: a separate kernel, full isolation.", "“Virtual machine”: its own system from a disk, Linux or Windows. See <a href=\"/guide/device-setup/#vm\">below</a>.", "The platform sets which profiles are available: unavailable ones are disabled.")],
  [field("Resource size", "Basic"), c("devices[].resource_preset"), lines("How many processors and how much memory the device gets.", "The panel shows what each size gives and marks those that need approval. The sum over all devices is shown above the diagram."), lines("The set of sizes and what each gives is defined by the platform; do not rely on fixed names or numbers.", "A size above the limit without approval can be saved, but the module cannot be published until the elevation is approved. The “Request elevation” button sends a request to the platform administrator.")],
  [field("Security profile"), c("devices[].security_preset"), "The set of rights of the container.", items("Values:", "“Standard”: ordinary rights and process debugging", "“Extended”: adds network administration (NET_RAW, NET_ADMIN) and /dev/net/tun; needed for NAT, filtering rules, tunnels and traffic capture")],
  [field("Start after", "Basic"), c("devices[].start_after"), "The device starts when the chosen ones are ready. It holds only at the start of the whole laboratory. A virtual machine is ready once the machine runs, not the service inside it: a container that needs the service waits for it itself.", lines("Nodes only, up to 8; never itself and never in a circle.", "None by default.", "<a href=\"/guide/network/#start\">Details</a>.")],
  [field("Icon on the schema"), c("visual_render"), "How the device looks on the schema. It does not affect the lab.", lines("Icons are grouped: network, servers, workplaces, security, industrial and IoT. There is a search by name.", "Default: server. It is saved in the module and travels with the archive; do not write it by hand (<a href=\"/guide/infrastructure/#layout\">in the file</a>).")],
])}
<h2 id="vm">Virtual machine</h2>
<p>It is a full machine with its own system. It works only where the platform supports it: if the profile is switched off, the reason is written next to it.</p>
${fieldTable([
  [field("Operating system", "Basic"), c("devices[].system"), "The system on the disk image.", `${c("linux")} (default) or ${c("windows")}.`],
  [field("Image", "Basic"), c("devices[].image"), "The disk of the machine, packed into an image. An ordinary application image does not fit. See “<a href=\"/guide/images/#vm-disk\">Images</a>”.", "Required."],
  [field("Disk, GiB", "Basic"), c("devices[].vm.disk_size_gib"), "The size of the machine's disk.", "1–1024; empty means 20."],
  [field("Firmware", "Basic → “Advanced”"), c("devices[].vm.firmware"), "Must match the image.", `${c("bios")} (default) or ${c("uefi")}.`],
  [field("Resource size", "Basic"), c("devices[].resource_preset"), "Machines have their own sizes. The platform sets the list.", lines(`By default: “Small” 1 CPU and 2 GiB (${c("vm-small")}), “Medium” 2 and 4 (${c("vm-medium")}, the default), “Large” 4 and 8 (${c("vm-large")}).`, `“Maximum” 8 and 16 (${c("vm-max")}) needs an approved elevation.`)],
  [field("Screen", "Access; switch"), c("access: {kind: vnc}"), "The participant sees the machine's screen in the browser and controls it.", "No port. Works only when the screen of virtual machines is switched on in the laboratory (off by default)."],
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
<p>Interfaces appear together with connections. The “Add interface” button adds an interface without a connection. Which mode to take and how to write routes: “<a href="/guide/network/#ip">Laboratory network</a>”.</p>
${terms([
  ["Closed row", "A summary: name, addressing in words with the address, gateway, number of routes and what it is connected to."],
  ["Changing", "Expand the row; only one is open at a time."],
])}
${fieldTable([
  [field("Interface name"), c("devices[].interfaces[].name"), "The name by which the interface is chosen in a connection (eth0).", "Lower case Latin letters, digits, hyphen; starts with a letter; up to 15 characters; not lo, eda, accessport; unique on the device. Otherwise the module cannot be published."],
  [field("Addressing"), c("interfaces[].ip.type"), "How the interface gets its IP address.", items("Values:", `“Static” (${c("static")}): one permanent address, with a gateway and routes if needed`, `“DHCP in the image” (${c("dhcp")}): a DHCP client inside the image takes the address`, `“DHCP from the platform” (${c("dhcp-preset")}): the platform configures the interface before the image starts`, `“No IP” (${c("none")}): an interface without an address; the participant can configure it`)],
  [field("IP address source", "For “Static”"), c("ip.addresses / ip.address_ref"), "“Manual” (an address in CIDR: 10.0.0.2/24) or from a laboratory gateway network: “from a gateway” and the gateway name plus “Host number in subnet”.", "Host number 2–254. The gateway must be in the laboratory."],
  [field("Gateway", "For “Static”"), c("ip.gateway / ip.gateway_ref"), "The default gateway for traffic beyond the subnet.", "Optional. For a gateway network: host 1 is the gateway itself."],
  [field("Static routes", "For “Static”; “Add route”"), c("ip.routes[]"), `“Destination network” (CIDR or a gateway network) and “Via IP” (the address of the next hop of the same IP version, or a host of a gateway network).`, "Optional."],
  [field("MAC address", "The last optional field"), c("interfaces[].mac"), "The hardware address.", "Empty: the laboratory assigns it. Your own address: unicast, not zero, not starting with 0a. Otherwise the module cannot be published."],
])}
<p>A network the participant has to configure themselves is written as “No IP” interfaces. The result is checked with state conditions (see “<a href="/guide/state-check/">State check</a>”).</p>
<h2 id="ports">Ports</h2>
${fieldTable([
  [field("Console ports", "“Add a console port”"), c("devices[].console_ports[]"), "Lines this device is managed from. This is a console port, not the <a href=\"/guide/device-setup/#access\">console in the browser</a>: without “User” it runs as root, /bin/login by default.", items("“What answers on the port”:", "“Program”: the platform runs a command, /bin/login as root by default", "“Native console: stdio”: the input and output of the device service, on one port only", "“Native console: TCP”: a TCP port on the device loopback", "Names console0…console99 or aux0…aux99, up to 4 ports.")],
  [field("Serial ports", "“Add a serial port”"), c("devices[].serial_ports[]"), "Other devices are managed from here: the port is opened in the terminal of this device.", lines("Names serial0…serial99, up to 16 ports.", `The default path is ${c("/dev/ttyCON<n>")}.`)],
])}
<p>Ports are connected with a console cable on the diagram. “Kernel log” on a console port is available only for the “MicroVM” profile.</p>
<h2>Initialization</h2>
<p>Everything that happens to a clean device before the service starts, in order:</p>
${stages([
  ["Files", "Written to the device."],
  ["Script", "Runs after the files."],
  ["Service command", "Starts last."],
])}
<p>Initialization runs as <strong>root</strong> and only on a clean file system: on the first start and on a reset, but not after a saved state is restored.</p>
${fieldTable([
  [field("Files", "“Add files”"), c("bootstrap.files[]"), "Files written to the device without any script.", lines("Up to 32 files.", "A file up to 256 KiB; all files and the script of a device together up to 512 KiB.", "Text in the field up to 64 KiB.")],
  [field("Path on the device", "File"), c("files[].path"), "The full path the file is written to. Absolute, unique.", "Required."],
  [field("File content", "File: “Text” or “File”"), `${c("files[].content")} or ${c("files[].source")}`, items("Where the content comes from:", "“Text”: you type or paste it", `“File”: an uploaded file; in the module file it is the path to a file in the archive (${c("source: files/config.yaml")})`), "Exactly one of the two."],
  [field("File owner, file group, permissions", "File"), `${c("owner")}, ${c("group")}, ${c("mode")}`, "Owner, group and permissions (octal: 0400).", "Optional. By default root, root, 0644."],
  [field("Script"), c("bootstrap.script"), "Setup commands run as root.", "Up to 64 KiB."],
  [field("Interpreter"), c("bootstrap.interpreter"), "What runs the script.", `${c("/bin/sh")} by default.`],
  [field("Time limit"), c("bootstrap.timeout"), "The longest initialization may run. Format: 60s.", "From 1s to 10m."],
])}
${ul([
  "Success is exit code 0 of the script. The script does not report readiness: the service does.",
  "After three failed attempts the device is marked “Initialization failed”. In a test you see which attempt it was (“attempt N of 3”).",
  "Configuration only: no downloads from the network and no package installation.",
  "Files and the script are delivered separately and are never stored in the device. Put what the participant must not see into the image, not into initialization.",
])}
<p>The answer of a task is passed here as an ordinary placeholder: the “Insert a value” button adds “Answer to …” with the task name (${c("{{task.<key>}}")} in the file).</p>
<p>A diagram variable is added as ${c("{{var.<name>}}")}. There is no separate “pass the flag” mechanism.</p>
${pre(`bootstrap:
  files:
    - {path: /srv/secret/flag.txt, content: "{{task.secret}}", owner: www-data, mode: "0400"}
  script: |
    echo "admin:{{var.admin_password}}" > /etc/app/users`)}
<h3 id="when">When and how initialization runs</h3>
${terms([
  ["When", "At the start of the laboratory, not when the image is built: at the first start, a reset and a restart without saved state. The image does not change."],
  ["Who and with what", "The script runs as root by the interpreter from the directory /. The default time limit is 5 minutes."],
  ["What is already there", "The files are written, the interfaces have their static and dhcp-preset addresses and routes, the environment variables are the ones the service gets. Neighbour devices, other than those chosen in “Start after”, may not be ready yet. A “DHCP in the image” address appears only with the client of the image."],
  ["Output", "Kept nowhere. A failure is reported only as an exit code or a time limit."],
  ["Failure", "Three attempts with pauses of 10 and 30 seconds. After that the service does not start and the laboratory does not become ready. A virtual machine has one attempt and reports no state."],
])}
<h3 id="files-or-image">A file in initialization or in the image</h3>
${terms([
  [`${c("content")}`, "Text in the document itself. Only here (and in env and the script) do {{task.…}} and {{var.…}} work."],
  [`${c("source")}`, "A file of the module archive, byte for byte, without substitutions."],
  ["Owner and mode", "By default owner root, group root (an owner without a group gives group root too), permissions 0644; missing directories are created as 0755 root. Owner and group must be in the image: files are placed before the script, so an owner the script creates is an initialization error. Use chown in the script then."],
  ["Into the image", "What is the same for everybody and large or needs packages. Do not write values that differ between teams into an image."],
])}
<h3 id="flag">How a flag gets into a device</h3>
${table(["Way", "What a participant with access to the device sees"], [
  [`An ${c("env")} variable`, "Always: the service and its child processes see it."],
  ["A file", "Only what the owner and mode of the file allow."],
  ["The script", "Only where the script put it. The script itself is not in the device."],
])}
${note("warn", "<strong>A flag file without strict permissions is read by anyone with a shell.</strong> The default 0644 opens the file to every user of the device: set the owner and permissions, for example 0400.")}
<p>A device may carry no answer, one or several. The value is written in at the start and stays the same for one team.</p>
<h2>Service</h2>
${fieldTable([
  [field("Service command"), `${c("devices[].command")}, ${c("args")}`, lines("The command that starts the service. By default it is taken from the image (shown as coming from the image); “Own command” replaces it, “Arguments” are added.", "If a device has initialization or an own command, a service command is needed. The image provides it; if the image does not know it, give your own, otherwise the start is rejected with the name of the device."), "Up to 32 command items and 64 arguments."],
  [field("Environment variables", "“Add variable”; “Import .env”"), c("bootstrap.env[]"), lines("Variables of the service process.", "They can be imported from a .env file with the button or by dragging the file onto the block."), lines("Up to 64. Name: letters, digits, “_”, not starting with a digit. A value up to 4096 bytes.", "May contain placeholders.")],
  [field("Secret variable", "Switch next to the variable"), c("env[].secret"), "The value is stored encrypted and is never shown to anyone again, not even to other authors of the module. Use: a licence key the author types once.", lines("A saved secret is shown as “Value is stored”; “Replace the value” opens a new field, an empty field keeps the current one.", "A participant inside the device still sees it.")],
  [field("Keep state after a restart", "The “Save delay” field appears under the switch"), c("persistence.enabled"), "The file system survives an unplanned restart. The /tmp directory is not kept.", lines("Off by default.", "For a container only: a MicroVM has no such switch.", `The delay is ${c("persistence.debounce")}: from 1s to 24h; only in the file and in this field.`)],
  [field("Own readiness signal"), c("wait_ready_file"), `The service reports itself that it is ready: it creates the file ${c("/run/ready")}.`, "Off by default."],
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
<p>A microVM becomes ready the same way as a container. A virtual machine is ready once the machine itself runs: its guest may still be booting.</p>
<h2 id="access">Access</h2>
<p>An access entry is only the participant’s way through the browser. Devices inside the laboratory need no entries: they reach one another over the network. A device without entries is seen by the participant only by VPN, if it is in the perimeter, or from another device.</p>
${ul([
  "It is a list of entries, at most one of each kind per device. If an entry exists, the kind is on.",
  "A laboratory has two entrances: VPN and web. Everything the browser does with a device goes through the web one.",
])}
${fieldTable([
  [field("Web access", "Switch"), `${c("access: {kind: http, port, protocol}")}`, "Publishes the port of the device's web service as a laboratory link. The port is part of the readiness conditions.", lines("“Port” 1–65535.", `“Protocol”: ${c("http")} or ${c("https")}; ${c("http")} by default.`)],
  [field("Browser terminal", "Switch"), `${c("access: {kind: terminal, command, user}")}`, `Console in the browser: the command line of the device on the laboratory page (not a <a href="/guide/device-setup/#ports">console port</a>). Fields “Command” (${c("/bin/sh")} by default) and “User” (empty means the user of the image; see <a href="/guide/device-setup/#console-user">below</a>).`, "If the image has no shell, the terminal does not open and shows an error, so check it in a test."],
  [field("Screen", "Virtual machine only"), c("kind: vnc"), "The machine's screen in the browser. See <a href=\"/guide/device-setup/#vm\">Virtual machine</a>.", "No port. Other kinds of access are forbidden for a machine."],
  [field("RDP"), c("kind: rdp"), "Reserved: saved, but not started.", "Do not use it."],
])}
<h3 id="console-user">Which user the console opens as</h3>
${ul([
  "An empty “User” field: the console always opens as the user of the image (root if the image names none), also on a device with initialization or an own command.",
  "For privilege escalation, when the image runs as root, set another user. Such a console has no kernel capabilities, while sudo and setuid programs work.",
  "A name or uid[:gid]. The name is looked up in /etc/passwd of the device only when the console is opened, so the initialization script may create the user.",
  "If there is no such name the console does not open; the laboratory still becomes ready, so check it in a test.",
])}
${pre(`access: [{kind: terminal, command: /bin/sh, user: player}]
command: [sleep, infinity]
bootstrap:
  script: |
    adduser -D player
  files:
    - {path: /root/flag.txt, content: "{{task.root}}", mode: "0400"}`)}
${ul([
  "Everyone who has the right to use a laboratory can use every enabled kind of access of any of its devices. There are no separate rights per device.",
  "An enabled kind can be inserted into a task description as a link: the “External link to a device” placeholder with the kind of access chosen.",
  "In the console you can only copy and paste text. Files get onto a device from the image, from initialization or through the VPN.",
])}
${note("warn", "<strong>The console is not for events.</strong> It is a capability of the cluster and the module, off by default at events. A participant with a shell can do what the module wants them to earn in another way. The console is needed for the author's test laboratory.")}
])}
`
export const lead = "Every section of the device setup window: what it is for, what to set and what the participant sees."
