// Long-form guide content (English): tasks of a variant.
import { c, field, fieldTable, fileOnly, items, lines, note, pre, table, ul } from "./_h"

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
  [field("Difficulty", "Task"), c("tasks[].difficulty"), lines("A guide for the participant to how hard the task is.", "The same in all variants.", "Points are set by the event that uses the module; by default 100, 200, 300, 500 and 800 from “Elementary” to “Expert”."), items("Allowed values:", `${c("elementary")} “Elementary”: first contact: one action guided by a hint`, `${c("easy")} “Easy”: one known technique`, `${c("medium")} “Medium”: several steps that need understanding`, `${c("hard")} “Hard”: a chain of techniques that needs experience`, `${c("expert")} “Expert”: a non-standard task for strong teams`)],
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
<p>A placeholder is a value that becomes known only after the laboratory is deployed: an address, a subnet, a link. In the editor it is inserted with the “Insert placeholder” button. In the file it is written in the ${c("placeholders")} list, and in the description as ${c("{{key}}")}.</p>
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
  [field("Kind of access", "For “External link to a device”"), c("access"), "What the link opens.", items("Allowed values:", `“Web page”: ${c("http")} (default): the web page of the device behind the platform proxy`, `“Console”: ${c("terminal")}: the console of the device`, `“Virtual machine screen”: ${c("vnc")}: the screen of a device with the “Virtual machine” profile`, `${c("rdp")}: reserved: accepted, but does not open. Do not use it.`)],
])}
<p>A rule for “External link to a device”: the device must have an access entry of the chosen kind (web page, console or screen). Otherwise the document is rejected with the name of the device and the kind. All links lead to a web address under the laboratories domain.</p>
${note("note", "<strong>A flag in the description.</strong> Do not write the answer in the description in plain text. Answer values reach a device only through the device setup (see “<a href=\"/guide/prystroi/\">Device setup</a>”).")}
<h2 id="theory">Theory</h2>
<p>Theory is only read: it has no difficulty, description, check, hints or placeholders. Other tasks cannot wait for theory, while theory itself can open after others (“Opens after”). It does not count in the participant's progress. Instead of a description it has <strong>content</strong>, shared by all variants.</p>
${fieldTable([
  [field("Kind", "Task strip: “Add: Theory”"), c("tasks[].kind"), "Practice or theory.", items("Allowed values:", `${c("practice")}: the default, the key may be omitted`, `${c("theory")}: only with ${c("cib-exercise/2.0")}`)],
  [field("Name", "Theory form"), c("tasks[].name"), "The name the participant sees.", "3–50 characters."],
  [field("Content", "Theory form"), c("tasks[].content"), "Text and inserts in the order they are shown. In the file it is a list of blocks.", lines("Up to 100 blocks, at least one to publish.", "All the text together is up to 200 KiB.")],
])}
<h3>How to write in the editor</h3>
${ul([
  "The content is one text. Write it as in any editor.",
  "To insert a picture, a video or a file, press “+” in the margin or type “/” at the start of a line.",
  "You can also drag a file into the text or paste it from the clipboard.",
  "An insert can be dragged, moved up or down (Alt+↑, Alt+↓) or removed.",
])}
<h3>Inserts</h3>
${table(["Insert", "Keys in the file", "Values and limits"], [
  ["Text", c("type: text, doc"), "The same editor as in the description, without placeholders."],
  ["Image", c("type: image, file, name, alt, caption"), lines("PNG, JPEG or WebP up to 5 MB. GIF is not accepted.", "“Picture description” is read by a screen reader. It is not the caption.", "The description is up to 200 characters in the editor and up to 300 in the file.")],
  ["Video file", c("type: video, file, name, title, caption, poster, subtitles"), lines("MP4 or WebM up to 50 MB. Insert a longer video by link.", "The video name is up to 120 characters in the editor and up to 300 in the file.", "The cover is a PNG, JPEG or WebP picture up to 5 MB. It is shown until the video is played.", "Subtitles are a WebVTT file (.vtt) up to 1 MB.")],
  ["YouTube / Vimeo", c("type: embed, provider, video_id, title, caption, poster"), lines("In the editor you paste a link. In the file you write only " + c("provider") + " (youtube or vimeo) and " + c("video_id") + ": addresses and HTML are not accepted.", "The cover works as for a video file.", "The participant loads the video from the service only when they start it.")],
  ["File", c("type: file, file, name"), "A file to download."],
])}
<p>The caption (${c("caption")}) is a line under a picture or a video, up to 300 characters. In the file, ${c("file")}, ${c("poster")} and ${c("subtitles")} are paths to files in the archive.</p>
${pre(`- key: intro
  name: How ARP works
  kind: theory
  content:
    - {type: text, doc: "ARP maps an IP address to a MAC address."}
    - {type: image, file: files/arp.png, alt: "An ARP request diagram", caption: "Request and reply"}
    - {type: video, file: files/demo.mp4, title: Demo, poster: files/demo.png, subtitles: files/demo.vtt}
    - {type: embed, provider: youtube, video_id: dQw4w9WgXcQ, title: Lecture}
    - {type: file, file: files/dump.pcap}`)}
`
export const lead = "Practice and theory: name, difficulty, description, files, check, order of opening and placeholders."
