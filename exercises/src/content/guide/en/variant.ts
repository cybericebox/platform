// Long-form guide content (English): variants.
import { c, field, fieldTable, fileOnly, items, lines, note, pre, table, terms, ul } from "./_h"

export const html = `
<h2>When you need a variant and when several values are enough</h2>
<p>A variant is tasks, files, answers and a laboratory. Each participant is given one.</p>
<p>Variants are needed so that different participants get different answers, files or images. Often something simpler is enough.</p>
${table(["Situation", "What to do"], [
  ["The variants would differ only in the answer, and that answer goes into the laboratory (into a file, a variable or a device script).", `Do not make variants. Give the task several values or “By pattern”: each participant gets one of them. In the “Add a variant” wizard the editor points this out itself and offers “Add a value to the task”.`],
  ["The answer does not go into the laboratory (the participant types it, and it is not inside the laboratory).", "There must be a single value: the participant has no way to learn which of several is theirs. Only different variants (or files for participants) give different answers then."],
  ["The files the participant gets differ, and so do the answers in them.", "A linked variant: “Other files and answers”."],
  ["The same network, but one device has another image.", "A linked variant: “Another device image”."],
  ["The text, the number of tasks, the hints or the diagram differ.", "A separate variant with its own full content."],
])}
<h2>Rules</h2>
${ul([
  "All variants of a version have the same number of tasks in the same order, of the same kind (practice or theory), with the same check, difficulty and hint levels.",
  "Theory blocks are shared: a change in one variant is carried over to all of them.",
  "A task name changed in one variant is carried over to all by the editor: task positions match each other.",
  "In a linked variant the answer values do not repeat those of the main variant and of its other linked variants.",
])}
<h2>Choosing a variant in the editor</h2>
<p>A variant is chosen in the “Variant N · Main” list at the right of the row of tabs. It stands there on “Tasks” and “Infrastructure” when there are several variants; with one variant its place holds the “Add variant” button.</p>
${ul([
  "The kind of variant in the label is “Main”, “Separate” or “based on N”.",
  "The list shows the weight of every variant.",
  "At the bottom of the list are “Add variant” and “All variants”.",
])}
<h2>Linked variant</h2>
<p>A linked variant (${c("linked_to")} in the file) takes everything from one main variant. It may have only the following of its own:</p>
${table(["What", "What for"], [
  ["Number and note (" + c("index") + ", " + c("note") + ")", `Internal data for the author. ${c("index")} is ignored: the number of a variant is its position.`],
  ["Weight (" + c("weight") + ")", "How often the variant is given out. Weight 2 means twice as often as weight 1. This sets a proportion without copying the variant."],
  ["Device image (" + c("device_images") + ")", "An own image for a device of the main variant: the same diagram, another image."],
  ["Task answers (" + c("tasks[].check.answer") + ")", "Own values, and for choices, pairs and spellings own lists. A missing list is taken from the main variant; the “As in variant N” button restores it."],
  ["Task files (" + c("tasks[].attachments") + ")", "Own files for participants: the same text, different artefacts."],
])}
${note("warn", "<strong>Nothing else can be changed.</strong> Names, descriptions, difficulty, hints, the kind of check, the diagram: any other key in a linked variant is an error. If something else differs, make a separate variant.")}
<p>The main variant cannot itself be linked.</p>
<p>In the editor a linked variant opens for viewing with a reminder that only answers, files and images can be its own. The “Set your own” button gives it its own list of answers. To change the rest, open the main variant.</p>
${note("warn", "<strong>Detaching cannot be undone.</strong> The “Detach” item turns a linked variant into a separate one: the content stays, but changes of the main variant no longer arrive.")}
<h2>All variants</h2>
<p>The “All variants” item opens a list (not a matrix). Every row starts with the same expand arrow.</p>
<p>Columns: “Variant”, “Weight”, “What differs”. An expanded row has the “Note for authors” field.</p>
${terms([
  ["Variant", "A main row has no indent. Linked ones are indented in this column only and labelled “based on N”."],
  ["Weight", "An ordinary number field, with the share in percent next to it."],
  ["Expanding a row", "Shows all tasks with answers and files and all devices with images."],
  ["The row's “…” menu", "“Detach”, “Duplicate as a separate copy”, “Delete”."],
])}
<p>In an expanded linked variant:</p>
${ul([
  "Files and answer values are its own (a flag without a value is generated at random).",
  "Lists of options, pairs and spellings without own ones are taken from the main variant.",
  "A device image is the same as in the main variant until an own one is set; “Reset” brings back the main image.",
])}
${note("warn", "<strong>Deleting a main variant.</strong> The variants linked to it are deleted with it.")}
<h2>The “Add a variant” wizard</h2>
<p>The wizard has at most two steps. On the first you choose a starting point, on the second what is different in the new variant.</p>
${table(["Starting point", "What it creates", "Second step"], [
  [field("Other files and answers"), "The same tasks and infrastructure. The files for participants and the answers differ.", "A list of tasks: tick the rows with something new; the field for the new answer and the files appear in the same row."],
  [field("Other answers"), "Only answers that do not go into the laboratory differ.", "A list of tasks with their answers. Answers that go into the laboratory are not changed here."],
  [field("Another device image"), "Everything as in the main variant except the images of the chosen devices.", "A list of devices: tick a device and give the new image."],
  [field("Copy of a variant"), "A full copy, changed separately afterwards. When chosen, the “Variant to copy” list appears (the current one by default).", "None: the button of the first step is “Create”."],
  [field("Empty variant"), "One empty task and an empty infrastructure.", "None: the button is “Create”."],
])}
${ul([
  "Fields of the first step: “Count” (1 to 50) and “Weight”.",
  "Buttons: “Next”, “Back”, “Create”, “Cancel”. In an answer field you can use “Paste a list”: one value per line, the first line goes to the first new variant, the second to the next one.",
  "The wizard rejects a value that is already in the main or another new variant, and an image equal to the main one (no variant is needed then).",
  "If all answers of the variant already go into the laboratory, the wizard explains that variants are not needed and offers “Add a value to the task”.",
])}
<h2>Variant fields</h2>
${fieldTable([
  [field("Variant N", "“Tasks” or “Infrastructure”: the “Variant N” list; “Add variant”"), c("versions[].variants[]"), "One variant.", lines("A published version needs at least one.", "The order in the list is the order in the file.")],
  [fileOnly, c("index"), "Ignored: the number of a variant is its position.", lines("Only in the file, an integer.", "The order of the variants gives their numbers.")],
  [field("Note for authors", "“All variants”, the expanded row of a variant"), c("note"), "An internal note on the variant. More on the “<a href=\"/guide/notes/\">Notes</a>” page.", "Optional. Not shown to participants."],
  [field("Weight", "“All variants”, column “Weight”"), c("weight"), "How often the variant is given out compared with the others: weight 2 is twice as often as 1.", lines("An integer from 1 to 100; if absent, 1.", "Outside the range is an error.", "A linked variant has its own weight.")],
  [field("based on N", "Variant list; the “Add a variant” wizard"), c("linked_to"), "Makes the variant linked to a main one.", lines("The position of the main variant, starting from 1.", "The main variant cannot itself be linked.")],
  [field("Image", "Linked variant: device setup, “Basic”"), c("device_images"), "Own images of a linked variant for devices of the main one. The rest of the device is taken from the main variant.", items("Only in a linked variant.", "The key is the name of a device of the main variant.", "The value is an image reference or " + c("{file: images/db-2.tar}") + ".")],
  [field("Task", "“Tasks” tab"), c("tasks"), "More on the “<a href=\"/guide/task/\">Task</a>” page.", "The same number and order in all variants."],
  [field("Infrastructure", "“Infrastructure” tab"), c("topology"), "More on the “<a href=\"/guide/infrastructure/\">Infrastructure</a>” page.", "Optional. A linked variant takes it from the main one."],
])}
<h3>Example: weight and an own image</h3>
<p>The main variant is given out twice as often as the linked one. The linked one has its own answer and starts the db device from another image.</p>
${pre(`variants:
  - weight: 2
    tasks: [...]
    topology:
      devices:
        - {name: db, type: node, image: postgres:16}
  - linked_to: 1
    weight: 1
    device_images:
      db: redis:7.4              # or {file: images/db-2.tar}
    tasks:
      - check:                   # the task by position, answer only
          answer: {values: ["ICE{example_flag_2}"]}`)}
<p>Tasks of a linked variant match the tasks of the main one by position, and only answers and files are allowed in them.</p>
`
export const lead = "A complete set of conditions: when variants are needed, what linked ones may change and how to add them."
