// Long-form guide content (English): typical errors of import, publishing and start.
import { c, items, lines, table } from "./_h"

const doc = (rows: string[][]) => table(["Error", "Cause", "How to fix"], rows)

export const html = `
<p>Errors come up on import, publishing and start. The codes are the same everywhere. A document error names the place: ${c("versions[1].variants[2]")} or a field such as ${c("check.state.conditions[2].port.port")}.</p>
<h2>File errors</h2>
<p>These errors stop the import at once.</p>
${doc([
  ["“invalid YAML at line N”", items("A YAML syntax error:", "double quotes around a “\\” character", "“#” in an unquoted value", "a tab"), items("Make it valid YAML:", "quote a value with “#”", "write patterns with “\\” in single quotes", "replace tabs with spaces")],
  ["unknown key", lines("A key is written wrongly (case, snake_case).", "Or the key is not allowed in this place, in a linked variant for example.", "Or this version of the format has no such key."), lines("Check the spelling against the field tables.", "Remove the extra keys.")],
  ["20990: unsupported schema", `${c("schema")} is neither ${c("cib-exercise/2.0")} nor ${c("cib-exercise/1.0")}, or a 1.0 document has theory or the new kinds of answer.`, `Write exactly ${c("cib-exercise/2.0")}.`],
  ["a file is not referenced or is missing", lines("The folder has a file the document does not name.", "Or the document refers to a missing file."), lines("Name the file in attachments, device files or an image, or delete it.", "Fix the path.")],
  ["a secret value needs a password", "A secret variable has a value and the archive is not protected with a password.", "Protect the archive with a password or remove the value."],
  ["an image is not imported this way", lines("The image registry is not configured.", "Or the image in the archive does not meet the requirements."), `Configure the registry; bring the image in line with the requirements on the “<a href="/guide/images/">Images</a>” page.`],
  ["23517: initialization file too large", "A file over 256 KiB, or the files and script of one device together over 512 KiB.", "Make it smaller or put it into the image."],
])}
<h2>Content errors</h2>
<p>These errors have a code. Import refuses only what saving a draft refuses too, and names the place. An incomplete draft, with a task without a check for example, is accepted by import, but it cannot be <strong>published</strong> until the error is fixed.</p>
${doc([
  ["23501: task key", "The key does not follow the rule or is repeated in the variant.", "Lower case Latin letters, digits, “_”; starts with a letter; up to 32 characters; unique."],
  ["23502: “Opens after”", "An unknown task, a reference to itself, a duplicate or a cycle.", `Fix the keys in ${c("requires")}.`],
  ["23503: check", "A task has no check, has both, or the kind differs between variants.", `Leave exactly one of ${c("answer")} and ${c("state")}, the same in all variants.`],
  ["23504: answer", `A wrong answer value. Field: ${c("check.answer.<key>")}.`, `Fix it by the “<a href="/guide/answers/">Answers</a>” page: ICE{...}, limits, pattern, lists of options, pairs and spellings, parameters for text only.`],
  ["23540: story or cover", `The story is over 64 KiB, not a document or has a placeholder; the cover is not a picture. Field: ${c("story")} or ${c("cover")}.`, "Shorten the story, remove the placeholder, take a PNG, JPEG, GIF or WebP."],
  ["23541: task kind", "Theory has a difficulty, description, check, hints or placeholders, practice has content, or the kind differs between variants.", "Remove what is extra; the kind must be the same in all variants."],
  ["23542: theory content", `A wrong block or empty content. Field: ${c("content[2].video_id")}.`, `Fix the block by the “<a href="/guide/task/#theory">Theory</a>” section.`],
  ["23544, 23545: theory picture or video", "A picture over 5 MB or a video over 50 MB; not PNG, JPEG, WebP or not MP4, WebM.", "Compress or convert the file; insert a longer video by link."],
  ["23546: text is not an editor document", `A description, story, theory text block or hint is written as an object that is not an editor document. Field: ${c("description")}, ${c("story")}, ${c("content[1].doc")} or ${c("hints[1].text")}.`, "In the file write such text as an ordinary string."],
  ["23547: start order of a device", `Only a node can start after others, and only after other nodes: at most 8, never itself and never in a circle. Field: ${c("start_after")}.`, "Remove the extra device from “Start after”. An unknown name in start_after in a file is 20980: the import stops, as on any reference that does not resolve."],
  ["23505: state check", `A wrong key of a condition (a field such as ${c("check.state.conditions[2].port.port")}), or a condition has no kind or several.`, `Fix the condition by the “<a href="/guide/state-check/">State check</a>” page. A condition has exactly one kind.`],
  ["23506: device setup", `A wrong field of initialization, a variable, access and so on: ${c("bootstrap.env[2].name")}, ${c("access[2].port")}.`, `Fix it by the “<a href="/guide/device-setup/">Device setup</a>” page.`],
  ["23507: diagram variable", "A wrong name or value of a variable.", "A name by the rule for variables; exactly one of “Fixed” and “Random by pattern”."],
  ["23202: “:” in a name", `The name of a device or an initialization variable contains “:”. The error names the device (${c("device")}) and the field: ${c("device")} or ${c("env[2].name")}.`, "Remove “:” from the name: a device name is a label of lower case Latin letters, digits and “-”, a variable name is Latin letters, digits and “_”."],
  ["23508: placeholder", `The reference ${c("{{task.<key>}}")} or ${c("{{var.<name>}}")} is not found.`, "Fix the name or create the variable."],
  ["23510: initialization", "The deployed initialization names a device that does not exist.", "Fix the device name."],
  ["23513: state at an event", "A task with a state is being connected to an event.", "Use an answer; state checks do not work at events."],
  ["23519: placeholder in a text", `A description or a hint has ${c("{{task.<key>}}")} or ${c("{{var.<name>}}")}. The error names the task and the field: ${c("description")} or ${c("hints[2].text")} (hints are counted from one).`, "Remove the placeholder: the participant reads these texts, and answer or variable values are not shown there. Keep only the task placeholders."],
  ["23520: reverse connections", `The ${c("reverse_connections")} key is on an Internet gateway.`, "Keep the key on a VPN gateway only, or remove it."],
  ["23522: too many gateways", `The laboratory has more gateways than the platform allows. The error names the first extra gateway (${c("device")}) and the limit (${c("limit")}).`, "Remove the extra gateways."],
  ["23523: two gateways in one network", `Two gateways are connected to one network, directly or through a switch or hub. The error names them in ${c("device")} and ${c("other_device")}.`, "Leave one gateway in the network."],
  ["23524: extra gateway settings", "A gateway has a key only a node may have: image, interfaces, access, initialization and so on.", `Leave only the gateway's own keys: ${c("dhcp")}, ${c("dhcp_ranges")}, ${c("dns")}, ${c("reverse_connections")}.`],
])}
<h2>Start errors</h2>
${doc([
  ["73509", "The laboratory cannot apply a requirement, RDP is given for example.", "Do not use RDP access: it does not start yet."],
  ["73511", "The command to run after the initialization of a device is unknown.", "Give a “Service command” in the “Service” section; it is required for images referred to by an external link."],
  ["73512", "The laboratory lacks a capability or size the module needs (checks, terminal, initialization, limit of files or checks).", "Choose a laboratory with the capability or reduce the module's requirements."],
  ["73514", "The task is waiting for others (“Opens after”).", "Do the named tasks first."],
  ["73515", "The task does not allow a manual check or is not a state task.", "Turn on “Allow a manual check”."],
  ["73516", "Too many manual checks (answer 429; no more than 3 a minute).", "Wait."],
])}
<h2>Errors of import into an existing module</h2>
${doc([
  ["22901, 22902, 22903", "The targets do not match the modules of the archive / one module of several items / there must be exactly one source.", "Check the archive and the choice of targets again."],
  ["22904", "Import into an open module: the archive must contain exactly one module.", "Leave one module in the archive."],
  ["22905", "The update and the replacement of the draft are not confirmed.", "Confirm the replacement in the import window."],
  ["72906", "The source or target changed after the check.", "Check the archive again."],
  ["72907", "This archive is already being applied with another choice of targets.", "Check the current import."],
  ["22908", "An update needs a saved unchanged source of the archive.", "Upload the archive again."],
])}
<p>The reasons images are rejected are described on the “<a href="/guide/images/">Images</a>” page.</p>
`
export const lead = "Import, publishing and start messages: the error, its cause and how to fix it."
