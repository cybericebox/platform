// Long-form guide content (English): publishing, versions and what an event gets.
import { note, table, ul } from "./_h"

export const html = `
<p><strong>What it is.</strong> The editor works on a working copy, the draft. “Publish” makes it a version that the catalog shows and that can be connected to an event. The status of a module in the header is “Draft”, “Published”, “Unpublished changes” or “Archived”.</p>
<h2>What is checked before publishing</h2>
<p>Press “Publish”. If there are errors, the “Fix before publishing” window opens: a list with a “Go to” button next to every item. The button leads to the task, condition, device or variable in question. A module cannot be published while errors remain. Messages start with the place (variant and task number).</p>
${table(["What is checked", "What is required"], [
  ["Practice", "a name (3–50 characters); a non-empty description; an answer; a flag value of the right form and not repeated; options, pairs or spellings filled in completely; exactly one check, answer or state; at least one condition"],
  ["Theory", "a name; at least one block with content; the text of a text block, a chosen file, a YouTube or Vimeo video link; the size and type of picture and video"],
  ["Module", "the story is not too large and has no broken placeholder; the cover is a picture"],
  ["Passing the answer", "several values, a pattern or a random flag must be passed into a device"],
  ["State conditions", "a port from 1 to 65535; a path with “/”; a command; user, path and action for “Permissions”; no unknown references; the device of a condition exists and is a node"],
  ["Devices", "an image is given; there is at least one connection; the web access port; no unknown reference in variables, files or the script; environment variable names"],
  ["Virtual machine", "the image is a disk, not an application; no web access, terminal, command or state checks; up to 8 interfaces; Windows without variables or a script"],
  ["Resources", "no resource size above the limit without approval"],
  ["Variants", "weight from 1 to 100; the same number of tasks, their kind and kind of check"],
  ["Variables", "no diagram variable without a name"],
])}
<p>The platform also checks placeholders: a reference that cannot be resolved is an error naming the field. Publishing errors have the same codes as import errors (see “<a href="/guide/pomylky/">Common errors</a>”).</p>
<h2>Versions</h2>
${ul([
  "<strong>Draft</strong> is the working copy. Import always creates a draft; the status in the document decides nothing.",
  "<strong>A published version</strong> is fixed. It cannot be changed; changes go into the next draft.",
  "<strong>A previous publication</strong> stays while events refer to it.",
  "The list of versions is in “Version history” of the “…” menu: the current copy, the published version, previous publications and versions saved by hand.",
])}
<h2>What an event receives</h2>
<p>An event is tied to <strong>one version</strong> of a module. A new publication and an import into the module change nothing at the event: it works on the version it is tied to until the organiser updates the connection to the new published version with the “Update” action.</p>
${ul([
  "The tasks of the new version are matched with the tasks of the event board by identifier, then by name (ignoring case and spaces at the ends). Matched tasks keep their points, order and publication; a new task appears unpublished.",
  "A removed task is taken off the board. If it has answer attempts, the update is rejected.",
  "Team laboratories that the new version really changes are recreated (after a confirmation); a finished event keeps its laboratories.",
  "A version with a state task cannot be connected to an event, updated to or returned to.",
  "A preview of the update shows what will change before the action itself.",
])}
${note("warn", "<strong>Do not update a module while an event is running.</strong> The platform does not forbid it: follow the rule yourself.")}
<h2 id="access">Module access</h2>
<p>A new catalog module is seen only by its author and by those with rights over the whole catalog. Access is given to people and groups, not to events, and only by the author: the “…” menu → “Access”, the “Module access” window.</p>
${ul([
  "Choose “Person” or “Group” (a group is there if you may see groups). A person is found by name or address.",
  "Choose a role, a “Valid until” date if needed, and press “Add”.",
  "“Remove” takes the access away. Events that already have the module keep working.",
  "“Hand over” makes somebody else the author: only they give access from then on.",
])}
${table(["Role", "What it gives"], [
  ["“Use”", "Adds to events."],
  ["“View”", "Also sees what is in the module, without the answers."],
  ["“Edit”", "Also sees the answers and edits the module."],
])}
<p>To add a catalog module to an event you need a published version, and whoever adds it needs a role from “Use” up. An event module is governed by the roles of that event. A published event module can be proposed with “Propose to catalog”: administrators review the proposal, and a copy appears in the catalog.</p>
<p>The header shows how the module fits events: “For competitions” means every task is answered by a flag; “Mixed” means there are other kinds too, which give no points at an event; “Not for events” means an event does not take such a module.</p>
<p>While adding, the organiser sees how many times the module has been shown and when it was last; only the events whose team includes the organiser are named.</p>
<h2>Archiving</h2>
<p>“Archive” hides a module from the catalog and forbids editing it and connecting it to new events. Events that already use it work as before. “Unarchive” brings it back.</p>
`
export const lead = "What is checked on publishing, what kinds of versions exist and which version an event receives."
