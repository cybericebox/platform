// Long-form guide content (English): tasks of a variant.
import { c, field, fieldTable, fileOnly, items, lines, note, pre, table } from "./_h"

export const html = `
<p><strong>What it is.</strong> There are two kinds of task. <strong>Practice</strong> is a step with its own text, difficulty, files, check and hints. <strong>Theory</strong> is material that is only read. The number, order, kind, difficulty and kind of check are the same in all variants. Below are the fields of a practical task; theory is described <a href="/guide/pidzavdannia/#theory">further down</a>. A question without a laboratory is practice with an answer, not theory.</p>
<h2>The “Tasks” tab</h2>
<p>On the left is the task strip: number, name (in full in the tooltip), kind of check and the “after N” link. The strip does not scroll with the form: the form scrolls on its own. On the right is the form of the chosen task. The sections of the form come in this order:</p>
<ol>
<li><strong>Name</strong> and <strong>Difficulty</strong>.</li>
<li><strong>Description</strong>.</li>
<li><strong>Files for participants</strong>.</li>
<li><strong>Check</strong>: the “<a href="/guide/prapory/">Answers</a>” and “<a href="/guide/stan/">State check</a>” pages.</li>
<li><strong>Opens after</strong>.</li>
<li><strong>Hints</strong>: the “<a href="/guide/pidkazky/">Hints</a>” page.</li>
</ol>
<p>Actions from the strip: “Add task”, “Move up”, “Move down”, “Delete task”. Deleting removes the task from all variants; tasks that depended on it lose that opening condition.</p>
<h2>Task fields</h2>
${fieldTable([
  [field("Name", "Task"), c("tasks[].name"), "The name of the task. Shown in the list and in links between tasks. A change is carried over to all variants.", lines("Required.", "Limits: 3–50 characters.")],
  [field("Difficulty", "Task"), c("tasks[].difficulty"), lines("A guide for the participant to how hard the task is.", "The same in all variants.", "Points are set where the module is used."), items("Allowed values:", `${c("elementary")} “Elementary”: a first acquaintance`, `${c("trivial")} “Trivial”: one obvious action`, `${c("easy")} “Easy”: one idea is needed`, `${c("medium")} “Medium”: several steps`, `${c("hard")} “Hard”: a deep check`, `${c("insane")} “Insane”: for the most experienced`)],
  [field("Description", "Task"), c("tasks[].description"), lines("The task text the participant reads.", "Required to publish."), lines("The same editor as everywhere: a formatting toolbar and the “Insert placeholder” button.", `In the file it is plain text; ${c("{{name}}")} inserts a placeholder of this task.`, `${c("\\{{")} gives two literal curly braces.`, "Text only, no images.")],
  [field("Files for participants", "Task; drag a file onto the form or “Add file”"), c("tasks[].attachments[].file"), lines("Files the participant gets with the task: logs, traffic captures, configurations.", "A linked variant may have its own."), lines("In the file it is a path relative to the module folder.", "Identical content is stored once.")],
  [fileOnly, c("tasks[].attachments[].name"), "The file name the participant sees.", "Only in the file. Up to 255 characters, without “/”, “\\” and control characters. The file's own name by default."],
  [field("Check", "Task"), c("tasks[].check"), "The kind of check: “Flag”, “Short text”, “One answer”, “Several answers”, “Matching” or “State”. Exactly one of two keys: " + c("answer") + " or " + c("state") + ".", "In a draft a task may have no check; to publish it is required."],
  [field("Opens after", "Task"), c("tasks[].requires"), lines("The task opens once the chosen ones are done.", "With nothing chosen it is open from the start."), lines("In the editor tasks are chosen by name; the list leaves out those that would form a cycle.", "In the file it is a list of keys, up to 32, no duplicates, not itself, no cycles.")],
  [fileOnly, c("tasks[].key"), `The name of the task inside the variant. ${c("requires")} and ${c("{{task.<key>}}")} refer to it.`, lines(`Lower case Latin letters, digits, “_”; starts with a letter; up to 32 characters.`, `If absent, it is ${c("task_<position>")}.`, "On a repeated import a task is recognised by its key, so do not change keys between imports.")],
  [field("Hints", "Task"), c("tasks[].hints"), "More on the “<a href=\"/guide/pidkazky/\">Hints</a>” page.", "Up to 10."],
  [field("Placeholders", "The “Insert placeholder” button in the description"), c("tasks[].placeholders"), "Values the platform puts into the description after the laboratory is deployed. See the table below.", "Optional."],
])}
<h2>Opens after</h2>
<p>This is an order lock. Until the chosen tasks are done, the next one is closed. At an event these links become locks between the tasks of the board: a closed task shows only its name and difficulty and accepts neither answers nor a manual check. Organisers can change the links at the event later: the document sets them but does not fix them.</p>
<h2>Placeholders in the description</h2>
<p>A placeholder is a value that becomes known only after the laboratory is deployed: an address, a subnet, a link. In the editor it is inserted with the “Insert placeholder” button (the “Laboratory values” and “Created in this task” sections). In the file it is written in the ${c("placeholders")} list, and in the description as ${c("{{key}}")}.</p>
${fieldTable([
  [field("Type", "“Insert placeholder” dialog"), c("kind"), "Which laboratory value to insert.", items("Allowed values:", `“Gateway subnet”: ${c("gateway.subnet")}`, `“IP address”: ${c("ip")}`, `“External link to a device”: ${c("external.link")}`, "The gateway or device must be in the infrastructure of the variant.")],
  [field("Gateway", "For “Gateway subnet” and “IP address” from a gateway"), c("gateway"), "The name of the laboratory gateway whose subnet is used.", "The name of a VPN or Internet gateway of this variant. If the gateway is renamed in the infrastructure, the placeholder does not change by itself: choose the gateway again."],
  [fileOnly, c("key"), `The name by which the description refers to the placeholder (${c("{{key}}")}).`, "Only in the file: the editor creates the name itself. Not repeated within a task."],
  [field("IP source", "For “IP address”"), c("ip_reference"), "The network the address is taken from.", items("Allowed values:", `“Gateway subnet”: ${c("gateway")}`, `“Static octets”: ${c("static")}`)],
  [field("Octets 1–3", "For “Static octets”"), c("octets_1to3"), "The first three numbers of the address separated by dots: 10.0.2.", "Three numbers from 0 to 255."],
  [field("Last octet", "For “IP address”"), c("last_octet"), "The last part of an IPv4 address.", "An integer from 0 to 255."],
  [field("Show mask", "For “IP address”"), c("show_mask"), "Adds the mask length to the address.", "Not used together with “As a link”."],
  [field("As a link", "For “IP address”"), c("as_link"), `Inserts a clickable scheme://IP:port/path link instead of text. Fields: “Scheme” (${c("http")} or ${c("https")}), “Port” (empty means the default), “Path”.`, "Port 1–65535. The path starts with “/”, up to 200 characters, without spaces and quotes."],
  [field("Device", "For “External link to a device”"), c("device_name"), "The device the participant reaches through the link in the description.", "The name of a device of the variant."],
  [field("Kind of access", "For “External link to a device”"), c("access"), "What the link opens.", items("Allowed values:", `“Web access”: ${c("http")} (default): the web page of the device behind the platform proxy`, `“Browser terminal”: ${c("terminal")}: the console of the device`, `${c("vnc")} and ${c("rdp")}: reserved: accepted, but the link is empty for now. Do not use them.`)],
])}
<p>A rule for “External link to a device”: the device must have an access entry of the chosen kind (web access or terminal). Otherwise the document is rejected with the name of the device and the kind. All links lead to a web address under the laboratories domain.</p>
${note("note", "<strong>A flag in the description.</strong> Do not write the answer in the description in plain text. Answer values reach a device only through the device setup (see “<a href=\"/guide/prystroi/\">Device setup</a>”).")}
<h2 id="theory">Theory</h2>
<p>Theory is only read: it has no difficulty, description, check, hints or placeholders. Other tasks cannot wait for theory, while theory itself can open after others (“Opens after”). It does not count in the participant's progress. Instead of a description it has <strong>content</strong>: blocks in order, shared by all variants.</p>
${fieldTable([
  [field("Kind", "Task strip: “Add: Theory”"), c("tasks[].kind"), "Practice or theory.", items("Allowed values:", `${c("practice")}: the default, the key may be omitted`, `${c("theory")}: only with ${c("cib-exercise/2.0")}`)],
  [field("Name", "Theory form"), c("tasks[].name"), "The name the participant sees.", "3–50 characters."],
  [field("Content", "“Add block”, “Move up”, “Move down”, “Remove”"), c("tasks[].content"), "Blocks in the order they are shown.", lines("Up to 30 blocks, at least one to publish.", "All the text of the blocks together is up to 200 KiB.")],
])}
<h3>Blocks</h3>
${table(["Block", "Keys in the file", "Values and limits"], [
  ["Text", c("type: text, doc"), "The same editor as in the description, without placeholders."],
  ["Image", c("type: image, file, name, alt"), "PNG, JPEG or WebP up to 5 MB. The picture description is up to 200 characters in the editor and up to 300 in the file."],
  ["Video", c("type: video, file, name, title"), "MP4 or WebM up to 50 MB. The caption is up to 120 characters in the editor and up to 300 in the file. Insert a longer video by link."],
  ["Video by link", c("type: embed, provider, video_id, title"), lines("YouTube or Vimeo. In the editor you paste a link; in the file you write only " + c("provider") + " (youtube or vimeo) and " + c("video_id") + ": addresses and HTML are not accepted.", "At an event the video loads only when the participant opens it; in a trial view it is a link to a new tab.")],
  ["File", c("type: file, file, name"), "A file to download."],
])}
${pre(`- key: intro
  name: How ARP works
  kind: theory
  content:
    - {type: text, doc: "ARP maps an IP address to a MAC address."}
    - {type: embed, provider: youtube, video_id: dQw4w9WgXcQ, title: Lecture}
    - {type: file, file: files/dump.pcap}`)}
`
export const lead = "Practice and theory: name, difficulty, description, files, check, order of opening and placeholders."
