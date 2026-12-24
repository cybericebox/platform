// Long-form guide content (English): the state check.
import { c, field, fieldTable, items, lines, note, pre, table, ul } from "./_h"

const kinds: [string, string, string, string][] = [
  ["File", "file", "Existence, type, content, pattern, sha256 checksum, permissions, owner, group.",
    `device: r1
file:
  path: /etc/frr/frr.conf
  contains: "router ospf"`],
  ["Directory", "directory", "Existence, permissions, owner, group, which names are in the directory and which are not.",
    `device: web
directory:
  path: /srv/app
  has_entries: [config.php, uploads]
  lacks_entries: [install.php]`],
  ["Process", "process", "Running or not: by name or by a command line pattern, by user.",
    `device: web
process:
  name: nginx
  user: www-data`],
  ["Port", "port", "Whether a port is listening; protocol, address, owning process.",
    `device: web
port:
  port: 8080
  address: 127.0.0.1`],
  ["Kernel parameter", "kernel_param", "The value of a sysctl parameter: exact or by pattern.",
    `device: r1
kernel_param:
  name: net.ipv4.ip_forward
  equals: "1"`],
  ["Service request", "request", "A TCP connection or an HTTP(S) request made from inside the device.",
    `device: r1
request:
  protocol: http
  host: 10.0.2.10
  port: 80
  path: /health
  status: 200`],
  ["Permissions", "permission", "Whether a user can read, write or execute a path.",
    `device: web
permission:
  user: www-data
  path: /etc/shadow
  read: false`],
  ["Command", "custom", "A command or script of the author run in the device. The only condition that runs code of the device.",
    `device: r1
custom:
  run: vtysh -c 'show ip ospf neighbor' | grep -q Full
  user: root`],
]

export const html = `
<p><strong>What it is.</strong> The “State” check asks the participant to type nothing. The laboratory looks at the devices itself and counts the task once all conditions hold. This suits tasks whose result is a change in the system: a configured network, a running service, correct permissions.</p>
${note("warn", "<strong>Academy only.</strong> A task with a state cannot be connected to an event: connecting, updating to such a version and going back to it are rejected (error 23513 with the name of the first such task). Use answers for competitions.")}
<p>State checks do not read a device with the “Virtual machine” profile: use an answer for such tasks.</p>
<h2>Check parameters</h2>
${fieldTable([
  [field("Mode", "“Check” section, kind “State”"), c("check.state.mode"), "When the state is counted.", items("Allowed values:", `“Once” (${c("once")}), the default: after the first success it is not checked again`, `“Continuously” (${c("continuous")}): shows the current state and can become not done again`)],
  [field("Check interval", "“Check” section"), c("check.state.interval"), "How often the laboratory checks the conditions. Format: a number and a unit (30s, 2m, 1h).", lines("From 5s to 24h.", "Empty or 0 means no schedule.", "Without an interval and without a manual check the laboratory never checks.")],
  [field("Allow a manual check", "“Check” section"), c("check.state.manual"), "The participant sees a “Check now” button.", "No more than 3 times a minute for one laboratory and task; after that the answer is 429 with the waiting time."],
  [field("Conditions (all must hold)", "“Check” section; “Add condition”"), c("check.state.conditions"), "The state is reached when every condition holds.", lines("From 1 to 20 conditions.", "Conditions are numbered and collapse.")],
])}
<p>A task with a state is counted when all checks of the laboratory have passed. In “Once” mode they must pass at least once, and the task stays counted. In “Continuously” mode they must be passing now.</p>
<h2>Condition</h2>
<p>A condition looks at <strong>one</strong> device (a node). It has a device, an optional time limit (from 1 s to 1 min) and exactly one kind. A condition holds when every key written in it holds. A condition has no message of its own for the participant: ordinary hints help.</p>
<p>In the editor the kind of condition is chosen from a list, and “File” has an “Exists” / “Absent” switch: “Absent” hides and resets all other expectations. The words in expectations are the same everywhere: “Exists”, “Contains”, “Matches the pattern” (a regular expression), “Equals”.</p>
<h2>Eight kinds of conditions</h2>
<p>The first seven read the state with the platform's own program inside the device and <strong>run nothing</strong> from the device: no shell, no utilities, no libraries of the image. The eighth, “Command”, runs the author's code.</p>
${table(["Kind", "What it checks", "Example (in the file)"], kinds.map(([name, key, what, example]) => [
  `<b class="g-label">${name}</b><small class="g-where">${c(key)}</small>`, what, pre(example),
]))}
<p>The placeholders ${c("{{task.<key>}}")} and ${c("{{var.<name>}}")} work in every text expectation of a condition (path, “Contains”, pattern, checksum, host, response body, output, command). They do not get into the device: the platform substitutes the values in the checker. In a pattern a value is substituted as literal text.</p>
<h3>Details of particular kinds</h3>
${ul([
  `<strong>File.</strong> “Contains”, “Matches the pattern” and the checksum need a regular file. Text is read up to 256 KiB: a bigger file is a check error. Permissions are written in octal: ${c("0640")}.`,
  `<strong>Process.</strong> At least a name (the command without the path) or a command line pattern is needed.`,
  `<strong>Kernel parameter.</strong> “Equals” or a pattern is needed.`,
  `<strong>Service request.</strong> The only network check, and it is made from inside the device: it shows what is reachable from that very device. TCP succeeds when the connection opens. HTTP(S) succeeds when the response code is the expected one (200 by default) and the body matches. Method: GET (default) or HEAD. Redirects are not followed, the HTTPS certificate is not verified, the body is read up to 64 KiB. The host is 127.0.0.1 by default.`,
  `<strong>Permissions.</strong> Checked without changing the system. At least one of the three actions (read, write, execute) is needed; the written value must match the real one.`,
])}
<h2>The “Command” condition</h2>
${ul([
  `Exit code 0 means done, any other means not done. If the command did not start or exceeded the time limit, it is a check error and the previous state stays.`,
  `The command runs as <strong>nobody</strong> if the “User” field is empty. Any other user, root included, is a deliberate choice of the author.`,
  `The catalog marks such a command with higher rights: it can hand them to the participant, because a privileged command may execute a file the participant has changed.`,
  `“Interpreter” is what runs the command; empty means ${c("/bin/sh")}. The command uses the shell and utilities of the device image: the author is responsible for them.`,
  `Optionally you can require “Output contains” or “Output by pattern”; without that only the exit code decides. The output is not shown to the participant.`,
  `The environment of the command is clean, with a fixed system path; variables of the image are not passed. The script is passed in memory and is not stored in the device.`,
])}
${note("warn", "<strong>Never write an answer, a flag or a secret in a command.</strong> A participant with root rights in the device can read the script while it runs. Put values to compare against into expectations with the placeholder " + c("{{task.<key>}}") + ".")}
${note("warn", "<strong>No check can be trusted against a participant with root rights in the device.</strong> They can create the required state by hand, whatever the condition checks. This is a question of module quality, not of platform security: checks are meant for the Academy, and the damage stays in the participant's own device. Design the module so that creating the state by hand is the solution, or accept that it can be bypassed.")}
<h2>Requirements for the laboratory</h2>
${ul([
  "The laboratory must have the checks capability turned on. Otherwise a start of such a task is rejected; in a test this shows as a missing capability.",
  "A condition must look at a node (a device with an image), not at a switch or hub.",
  "The kind of check of a task is the same in all variants.",
  "Checks for Windows devices will come later: for now they are for Linux only.",
])}
`
export const lead = "The laboratory checks the devices itself: eight kinds of conditions, modes, the author's command and what cannot be trusted."
