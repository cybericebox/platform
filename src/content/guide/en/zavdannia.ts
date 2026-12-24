// Long-form guide content (English): the card of the module and the header of the editor.
import { c, field, fieldTable, fileOnly, lines, note, table, ul } from "./_h"

export const html = `
<p><strong>What it is.</strong> A module is the top level: the name, description and tags of the card in the catalog, the cover and the story. Under it are versions, and in them variants and tasks. The <strong>General</strong> tab describes all of this. Its fields are split into “For authors” and “What the participant sees”, the cover stands beside them. While viewing, empty fields are left out. The editor and the file describe the same fields: the table gives the label of the field in the editor and the key in ${c("exercise.yaml")} or ${c("exercise.json")}.</p>
<h2>The “General” tab</h2>
${fieldTable([
  [field("Name", "“General” tab"), c("exercise.name"), "The name of the module in the catalog. Shown in lists and in search.", lines("Required.", "Limits: 3–50 characters.", "If the name is taken, import adds “ (імпорт N)” (“import N”).")],
  [field("Description", "“General” tab"), c("exercise.description"), lines("A short description for the catalog and search.", "This is not the text of a task."), lines("Optional.", "Up to 2000 characters.")],
  [field("Tags", "“General” tab"), c("exercise.tags"), "Words for finding the module. Add a few short ones.", lines("Up to 20 tags, each up to 30 characters.", "Stored in lower case, duplicates are dropped.")],
  [field("Cover", "“General” tab"), c("versions[].narrative.cover"), lines("The picture of the module in the list, next to the name.", "Without your own picture the cover is drawn from the tags, name and description.", "Belongs to the version."), lines("Optional. PNG, JPEG, GIF or WebP.", "In the editor the file is up to 5 MB; on import the picture is up to 16 million pixels.", "In the file it is a path relative to the module folder.")],
  [field("Story", "“General” tab"), c("versions[].narrative.story"), lines("The circumstances and goal of the module in words for the participant: what they read before the tasks.", "The description is different: it is the card in the catalog for authors."), lines("Optional. The same editor as for a task description, with the same placeholders (address, subnet, link to a device); logins are written as text.", "Until the stand is started, the participant sees a dash instead of the value.", `Up to 64 KiB. In the file it is text or an editor document; the placeholders are ${c("versions[].narrative.placeholders[]")}.`)],
  [field("Module files", "“General” tab"), c("versions[].narrative.files[]"), lines("Files shared by the whole module: the participant gets them on the first screen while the module is open to their team.", "Belong to the version."), lines("Optional. The name has no “/” or “\\”, no duplicates.", `In the file: ${c("file")} (a path relative to the module folder) and, if needed, ${c("name")}. Only ${c("cib-exercise/2.0")}.`)],
  [field("Administrator note", "“General” tab"), c("versions[].admin_note"), lines("An internal note on the version.", "More on the “<a href=\"/guide/notatky/\">Notes</a>” page."), "Optional. Not shown in the catalog or to participants."],
  [fileOnly, c("schema"), lines("The version of the document format.", "Written first."), lines(`${c("cib-exercise/2.0")}. ${c("cib-exercise/1.0")} is also accepted, but without theory and the new kinds of answer.`, "Import rejects any other value.")],
  [fileOnly, c("id"), "Identifiers of the module, version, variant, task, hint and device.", lines("Only in the file: the editor issues them itself.", "Export writes them so that a repeated import recognises the module. See “<a href=\"/guide/arkhiv/\">Archive</a>”.")],
])}
<h2>About the module</h2>
<p>Next to the fields on “General” there is a small read-only panel: the published version, the number of tasks and variants, the average difficulty, the laboratory resources, the owner event, the author and the events that use the module. Nothing can be changed there.</p>
<h2>Editor header</h2>
${table(["Element", "What it does"], [
  ["Name, status, “Saved”", lines("Status: “Draft”, “Published”, “Unpublished changes” or “Archived”.", "Next to it you see that changes are being saved (“Saving…”) or are already saved (“Saved”).")],
  ["“Back to catalog”", "Returns to the list of modules."],
  ["“Test”", `Starts the module as the participant will see it. See “<a href="/guide/testuvannia/">Testing</a>”.`],
  ["“Done” / “Edit”", "“Done” turns editing off so the module can be looked over safely. “Edit” turns it on again."],
  ["“Publish”", `Makes the version visible in the catalog after a check. See “<a href="/guide/publikatsiia/">Publishing and versions</a>”.`],
  ["The “More actions” menu (“…”)", ul([
    "“Module file (YAML)”: the “Document” window, the document in the archive format as the editor builds it right now. Read only, with a “Copy” button.",
    "“Version history”: the current copy, previous publications and versions saved by hand.",
    "“View as a participant”: walk through the module as a participant, without the laboratory.",
    "“Save a version”.",
    "“Access”: a catalog module only; see “<a href=\"/guide/publikatsiia/#access\">Module access</a>”.",
    "“Propose to catalog”: a published event module only.",
    "“Import update”, “Duplicate”.",
    "“Export”: see “<a href=\"/guide/arkhiv/\">Archive and examples</a>”.",
    "“Archive” / “Unarchive”.",
    "“Discard changes”: return the copy to the published version.",
    "“Delete”: not available while events use the module.",
  ])],
])}
${note("note", "<strong>Archiving.</strong> The module disappears from the catalog; it cannot be edited or connected to new events. Events that already use it work as before. “Unarchive” returns it to the catalog.")}
`
export const lead = "The top level of a module: name, description, tags, cover, story and the editor header."
