// Long-form guide content (English): the archive, export, import and the full example.
import { BRAND, c, lines, note, pre, stages, table, terms, ul } from "./_h"

export const html = `
<h2>What is in the archive</h2>
<p>An archive is a .zip file with a module. “Export” creates it, and “Import” accepts it in any ${BRAND} installation.</p>
<p>The archive is also handy for an author without the editor: write the description in a text file and import it.</p>
${pre(`example-task.zip
├── exercise.yaml            (or exercise.json: one of the two)
├── manifest.json            (written by export; not needed for import)
├── files/                   (files for participants and content for devices)
│   ├── cover.png            (module cover)
│   ├── journal.log
│   └── r2-frr.conf
├── images/                  (device images, if they are in the archive)
│   └── web.tar
└── sources/                 (source code, optional)
    └── web/Dockerfile`)}
${ul([
  "A module lies in the root of the archive or in its own folder. Several folders in one archive are several modules.",
  `A module folder holds ${c("exercise.yaml")} or ${c("exercise.json")}, not both, plus the files named in the document.`,
  "<strong>Every file must be named in the document</strong>: an extra file is an error, and so is a missing one. The sources/ folder is the exception.",
  `Keys are written exactly as in this guide (lower case, snake_case). <strong>An unknown key is an error</strong>, including a key that does not exist in this version of the format.`,
  `The ${c("schema")} field is ${c("cib-exercise/2.0")} or ${c("cib-exercise/1.0")}. Other values are rejected.`,
  "A 1.0 document is read as before, but without theory and the new kinds of answer. Export writes 2.0 only for a module that needs it, and 1.0 for any other.",
  `Import always creates a <strong>draft</strong>. The ${c("status")} field in the document decides nothing and never publishes.`,
  "If the document holds several versions, one is taken: the draft, otherwise the published one, otherwise the newest. A generator writes exactly one version.",
  "The cover, pictures, videos and theory files lie in the archive as ordinary files named in the document.",
  "The archive size, number of entries and unpacked volume are set by the platform configuration.",
])}
<h2>Source code</h2>
${ul([
  `The ${c("sources/")} folder in a module folder is the source code the images and files were built from. The document does not link to these files.`,
  "The platform keeps it with the module, apart from the files for participants. Participants never see it; access to it is the same as to secrets.",
  "An update from an archive replaces the content in full: an archive without sources/ leaves the new draft without source code.",
])}
<h2>Export</h2>
<p>The “Export” item of the “…” menu opens the “Export module” window.</p>
${table(["Option", "What it does"], [
  ["With images", "Device images go into the archive. The archive becomes very large and takes longer to prepare."],
  ["With source code", "The sources/ folder goes into the archive. The archive is encrypted with a password, as with secrets."],
  ["Include secrets", lines("Secret variables of devices go into the archive.", "A password and its confirmation are required: the whole archive is encrypted with the password.", "Such an archive cannot be opened without it, so keep it safe.")],
])}
${note("warn", `<strong>Export without a password.</strong> Answers, files for devices and the initialization script lie in the archive <strong>in the open</strong>. Secret variables do not get into such an archive: after import their values will be empty. A secret value is allowed only in a password-protected archive; in an unprotected one it is rejected.`)}
<p>Export writes all versions with identifiers (so that a repeated import recognises the module), the files and ${c("manifest.json")} with checksums. Several modules go into one archive, each in its own folder.</p>
<h2>Import</h2>
${stages([
  ["Choose the archive", "In the “…” menu of the catalog page, “Import from an archive” (or the “Import an archive” way while creating a module). Drag the .zip into the window or press “Choose file”. You can also download an example archive here."],
  ["Check", "The platform checks the archive at once and writes nothing. For a protected archive press “Password-protected archive?” and type the password."],
  ["Table", "Look through “From the archive”, “Where”, “What changes”. The arrow in a row opens the report."],
  ["Import", "Press “Import”. The button shows how many modules will be created and updated. The archive is applied in full or not at all."],
])}
${terms([
  ["Where new ones go", "To the platform catalog or to an event: that is the “New modules go to” field. A single new module without notes opens at once."],
  ["Large archive", "Imported in the background: the window can be minimized."],
  ["Update from a module", "“Import update” in the “…” menu; the archive must then hold one module."],
])}
${table(["Mark in the table", "What it means"], [
  ["“Matched by ID”, “Chosen manually”", "The module of the archive will update an existing one."],
  ["“Not in the catalog”, “New module”", "A new one will be created."],
  ["“No changes”", "The archive brings nothing new."],
  ["“Replaces the draft”", "The module has unpublished changes. The platform asks for confirmation before replacing them."],
  ["“Another ID in the archive”", "The archive comes from another module, and you chose the target yourself."],
  ["“Can be published” or the number of errors", "Whether the result will pass publishing. Errors do not stop the import."],
])}
<h3>A new module or an existing one</h3>
${table(["Rule", "What happens"], [
  ["Where to", "Every module of the archive has a target: create a new one or update a named existing one. The target can be changed; two modules of an archive cannot have the same target."],
  ["Suggestion", lines(`The platform suggests an update only if the document has ${c("exercise.id")}, such a module exists, is not archived and you can change it.`, `A document without ${c("exercise.id")} is never matched with an existing one (not even by name): there will be a new module with the warning ${c("no_exercise_id")}.`, "You can still choose an existing one by hand.")],
  ["Result", lines("Always a draft.", "An unfinished file imports too: as a draft with a report of what is missing.", `An update <strong>replaces the working content</strong> of the target in full: nothing is merged field by field.`, `Import does not touch the published version or the versions pinned by events and <strong>does not publish</strong>.`)],
  ["Replacing a draft", "If the target already has a draft, you must confirm the replacement. If the source or target changed after the check, check the archive again."],
  ["No changes", `If the archive brings nothing new, the result is “No changes” and no new draft is written.`],
  ["A second import as new", "The name gets the suffix “ (імпорт N)” (“import N”)."],
  ["Import into an open module", "The target is fixed; the archive must contain exactly one module."],
])}
<h3>What is matched with what on an update</h3>
<p>What is matched keeps its identifier, so answers, locks and checks that refer to it stay valid.</p>
${table(["What", "How it is matched", "If not found"], [
  ["Variant", `By ${c("id")}, then by order (the n-th unmatched with the n-th). A variant has no name.`, "A new variant. One that was saved but is not in the archive is removed from the draft."],
  ["Task", `By ${c("id")}, then by the ${c("key")} key. <strong>Not by name.</strong> A task without a key gets ${c("task_<position>")}.`, "A new task. One absent from the archive is removed from the draft."],
  ["Device", `By name only. Renaming means “remove” and “add” with a new identifier.`, "New or removed."],
  ["Hint", `By ${c("id")}, then by position.`, "New or removed."],
])}
<p>A matched task takes the saved key, and references of the document to its key (${c("requires")}, ${c("{{task.<key>}}")}) are rewritten. If the saved key is already taken by another task of the document, the task keeps the document's key and the warning ${c("task_key_conflict")} appears.</p>
<h3 id="stages">Three stages of findings</h3>
${ul([
  "Structure: the import refuses. Only what saving a draft refuses too: the file cannot be read, an unknown key, a reference to a device that is not there, sizes over the limit.",
  "Publication: the module imports as a draft but cannot be published.",
  "Warning: nothing is refused, the author is told.",
  "The editor shows these warnings too: an unknown name in the picture of the diagram in red with a button that removes it, an own address and DHCP with nobody to serve it at the address field and the interface mode.",
])}
<h3>The check report</h3>
${table(["Part of the report", "What it says", "What it blocks"], [
  ["What happens to the variants", "For every variant: kept, added or removed; and in it tasks and devices: kept, added, removed.", "Nothing."],
  ["Blocks publishing", "Errors because of which the result cannot be <strong>published</strong>: version errors, then those of every variant, then platform requirements (node profiles, infrastructure, resources). Each has a code, a message and a place in the document.", "Publishing only. A draft with problems is still imported."],
  ["Warnings", `${c("no_exercise_id")}, ${c("task_key_conflict")}, ${c("used_by_events")} (the module is connected to events), ${c("removed_task_has_attempts")}, ${c("running_labs")} (there are running laboratories).`, "Nothing."],
  ["Warnings of the check", lines(`${c("own_address_in_platform_range")}: an own address in 10.128.0.0/9; it may meet a network the platform hands out.`, `${c("layout_unknown_name")}: ${c("visual_render")} names a device, port or icon that is not there; the entry stays until it is fixed.`, `${c("dhcp_without_server")}: a DHCP interface on a network without a gateway with DHCP on; whether the device starts cannot be known beforehand.`), "Nothing."],
  ["Events that use the module", lines("Events that use the target (archived ones too): whether they are tied to the published version, how many laboratories are running.", "Which tasks an event will <strong>lose</strong> and which it will <strong>gain</strong> if the draft is published and the organiser updates the connection.", "Next to a lost task you see the number of attempts and solves."), lines("The mark “moving the event to the new version would be refused”: the event will not be able to move over, because a removed task has attempts or the event's variant will not exist.", "It does not stop the import; it blocks updating the event.")],
])}
${note("note", "<strong>Import changes nothing at events.</strong> An event keeps its pinned version until the organiser updates it.")}
<p>Errors of the document itself (a broken key, an unknown field, a wrong schema, a secret in an unprotected archive, an initialization file that is too large) stop the import at once.</p>
<p>They point to the place in the document: ${c("versions[1].variants[2]")}. The list: “<a href="/guide/pomylky/">Common errors</a>”.</p>
<h2 id="examples">Full example</h2>
<p>Below is a full document with all keys, in YAML and JSON. It is loaded from the platform, so it always matches the current format. Copy and change it.</p>
<div data-guide-examples></div>
`
export const lead = "What is in the archive, how export and import work, what the check report shows."
