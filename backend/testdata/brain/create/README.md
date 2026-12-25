# The create archive (a brand-new task)

`sample.cybericebox.zip` is the archive of a NEW task in the platform's import format. `exercise.json` and `entries.txt` next to it are
the unpacked document and the list of entries. All three are made by `TestBrainCreateSample` from the daemon's own code (the edit sample
of the same task with every platform id taken out and the secret variable `DB_PASSWORD` declared with an empty value); regenerate with
`go test ./internal/useCase/exercise -run TestBrainCreateSample -update-brain-fixtures`. For a small hand-written, publishable create see
`../tasks/web-dynamic/exercise.yaml` (a dynamic task with one web device). The edit side is `../edit/README.md`.

## The container

* A **ZIP** (deflate), never a tar/gzip: `archive.go:871` (`ReadArchiveV1`) opens it with `archive/zip`; a `.tar.gz` is refused ("not a valid zip file") and has no converter.
* Exactly **one task folder**: the zip root, or one directory, that holds `exercise.json` **or** `exercise.yaml` (both is an error;
  several folders = "import it as a bundle"; a folder inside another is refused) — `archive_layout.go:90` (`splitTaskFolders`), `archive_jsonc.go:59`
  (`pickExerciseDocument`).
* `manifest.json` at the root is **optional** (`{"version":1,"checksums":{"<entry>":"<sha256 hex>"}}`); when present every listed entry is
  checked (`archive.go:1021`). The daemon adds it itself when it builds an archive.
* Entry names: relative, no `..`, no symlinks, no duplicates (NFC-normalized; a backslash is a slash); `__MACOSX/`, `.DS_Store`,
  `Thumbs.db`, `desktop.ini` are dropped (`archive_layout.go:45-86`). Limits: 512 MiB archive, 1000 entries by default (the platform
  settings may change them); the document itself is capped (`maxExerciseDocBytes`).
* Device **image files** inside the archive (`image: {"file": "..."}`) make the import a background job; a plain reference
  (`"image": "nginx:1.27"`) does not.

## The document `exercise.json` (or `exercise.yaml`, same keys)

The importer decodes it **strictly**: the exact, case-sensitive keys below only, no trailing data; an unknown key is an error
(`decodeArchiveV2` in `archive_v2.go`, with `checkArchiveKeys` over the Go structs). JSON comments are accepted in `exercise.json` (JSONC).
`schema` must be exactly `"cib-exercise/1.0"`. **The Go structs are the schema:** `internal/useCase/exercise/archive_v2.go`
(`archiveDocV2` and the `archive*V2` document structs); the domain types they reuse (`Placeholder`, `Interface`, `Access`, `Opponent`, observations) are
in `internal/model/exercise/`. A **JSON Schema (draft 2020-12)** is generated from
those structs: `testdata/brain/schema/cib-exercise-1.0.schema.json` (`go generate ./internal/useCase/exercise`; a test fails when it drifts, and
the samples and `tasks/web-dynamic` are validated against it). It covers keys, types, enums and the keys that cannot be omitted, with
`additionalProperties: false` everywhere. Strip JSONC comments before validating. Publish-time rules (a check on every task, a resolving device graph,
limits, linked files) are not in the schema; the prose below lists them.

```
document   {schema, exercise{id?,name,description?,tags?}, versions[]}
version    {id? (ignored), status? (draft|published|checkpoint), exercise? , admin_note?, label?, variants[]}
variant    {id?, index?, note?, linked_to?, weight?, device_images?, tasks[], topology, opponents?}
task       {id?, key?, name, description (rich text), difficulty, requires[]?, check, attachments[]?, placeholders[]?, hints[]?}
check      exactly one of  answer {type: flag|text, values[], input_hint?, ignore_case?, trim?}
                          state  {mode: once|continuous, interval?, manual?, conditions[]}
hint       {id?, text, level: nudge|direction|steps|near_solution}
topology   {variables[]?, devices[], connections[], visual_render? {icons?, positions?, label_offsets?, port_label_offsets?, canvas?}}
device     {id?, name, type: node|unmanaged-switch|hub|vpn_gateway|internet_gateway (container = old spelling of node),
            profile: container|microvm|vm, image (ref string | {file}), security_preset: standard|extended, resource_preset,
            interfaces[], command[], args[], system, hardware, bootstrap?, access[], persistence?, wait_ready_file,
            dhcp, dhcp_ranges[], dns, reverse_connections}
bootstrap  {timeout?, env[{name, value, secret?}], files[{path, content|source, owner?, group?, mode?}], script?, interpreter?}
connection {endpoints[{kind: device, device (name), interface}]}
attachment {file (path in the task folder), name?}
```

* **What the importer requires** (parse and `validateImportContent`, `archive.go:222`): `schema`, `exercise.name` (the platform's name
  and description limits apply), at least one version (`versions: at least one version is required`), enum values spelled as above
  (`difficulty`: `elementary|easy|medium|hard|expert`), a `name` on every task and a `name` and `type` on every device,
  device names unique inside a variant, every linked file present in the archive, every device and task a connection,
  placeholder or condition names resolving to something in the document. Nothing else is needed: an incomplete **draft** imports.
* **What the author is held to at publish, not at import** (`ValidateForPublish`, `internal/model/exercise/version.go`): exactly one of
  `answer`/`state` in every task's `check`, a non-empty description, a device graph that holds (connections resolve), placeholders that
  resolve, a single fixed flag value unless the flag is delivered to a device, task name 3-50 characters, **and no secret variable
  without a value**. A version imported from an archive always lands as a draft, whatever `status` it names.
* **Ids are optional everywhere** (`exercise.id`, `variants[].id`, `tasks[].id`, `hints[].id`, `devices[].id`): the platform gives its own.
  Devices are addressed by **name** (connections, placeholders, state conditions); `device_id` in an endpoint is only for a re-import.
  A task `key` is a slug `^[a-z][a-z0-9_]{0,31}$` (`bootstrap.go:249`), made by the platform when absent; `requires` and the
  `{{task.<key>}}` substitution use it.
* **Fields that are NOT in the schema** (for example `story`, `kind`, `category`): refused as unknown keys. Use
  `exercise.name`, `exercise.description` and `exercise.tags` for what a card shows; there is no category or kind field.
* **Secret variables:** a `bootstrap.env[]` entry with `"secret": true`, declared with an **empty** `value`; a non-empty secret value in an archive that comes
  back from an edit is refused (the save fails). The platform lists the secrets
  without a value as the version's *missing secret values*; the author enters them in the editor and the version cannot be published
  before. Ordinary variables carry their values.

## Rich text

`description`, `narrative.story` and the `doc` of a text block are either **a plain string** (the import makes the document: a
blank line starts a paragraph, `{{key}}` in a description or in a story is a placeholder of that task or of the narrative) or **an editor document**:

```json
{"root": {"type": "root", "children": [{"type": "paragraph", "children": [{"type": "text", "text": "Hello"}]}]}}
```

Any other object is refused on import and on save, with the path of the field: a page shows nothing for it. When in doubt,
write a plain string. `hints[].text` is a string: plain text, or an editor document written as JSON; an object with a `root`
key must have the shape above.

## Where files go (`files/`)

The importer accepts any relative path for a file the document links (`attachments[].file`, `bootstrap.files[].source`, `image.file`),
relative to the task folder. The export writes this convention (`archive_export_paths.go`, `assignExportPaths`), and an archive may use
it or any other: `files/v<V>/variant-<N>/<T>/<name>` for a file of one subtask, `files/v<V>/shared/<name>` for one used in several
variants of a version, `files/shared/<name>` for one used in several versions. `<V>` is the 1-based position of the version in
`versions[]`, `<N>` the 1-based position of the variant in the version, `<T>` the 1-based position of the task in the variant; the
same bytes are stored once. A new task has one version, so `files/v1/...`.

## cib-exercise/2.0

`exercise-2.0.json` is a hand-written example with every kind of task; the files it names are in `files/`. Its schema is
`pkg/exercisecheck/cib-exercise-2.0.schema.json`. The schema describes a finished module; the import also accepts unfinished
drafts, and `pkg/exercisecheck` decides.

### What differs from 1.0

* `schema` is `"cib-exercise/2.0"`. The keys below are refused in a document that declares 1.0. The export writes 2.0 only for a
  task that needs it.
* A task has `kind`: `practice` (also when absent) or `theory`, the same at a position in all variants. A theory task has
  `content` and may have `attachments` and `requires`; it has no `check`, `difficulty`, `description`, `hints` or
  `placeholders`, and no task may require it.
* `content[]` blocks: `text {doc}`, `image {file, name?, alt?}`, `video {file, name?, title?}`, `file {file, name?}`,
  `embed {provider: youtube|vimeo, video_id, title?}` (an id, never an address). `doc` is plain text or an editor document.
* `check.answer.type` also takes `one`, `many` and `match`:
  `options[{id?, text, correct?}]` (one, many), `pairs[{left_id?, left, right_id?, right}]` and
  `distractors[{id?, text}]` (match). Item ids are given on save when absent.
* A `text` answer may list what is right instead of `values`: `accept[]` (spellings) and/or `pattern` (RE2).

(`check.state` and `narrative` are part of 1.0 too.)

* `narrative.placeholders[]`: what the `{{key}}` of the story stand for, written like the placeholders of a task. The story
  opens every variant, so each variant's topology must meet them.
* `narrative.files[]` (2.0 only): files of the whole module, written like the attachments of a task
  (`{file, name?}`). A participant gets them where the module opens, only while it is open to them.

### What the import refuses

The import refuses only what a draft save refuses, so the export of any draft imports again. The full list is in the
package comment of `pkg/exercisecheck`. Besides the document itself (unknown or mistyped keys, unknown enum values, bad
ids, missing or unlinked files, size limits) it covers:

* The example must be a ZIP with every file the document names and no other file.
* Names are trimmed before they are counted; tag limits are in bytes; the limits of `doc`, of expected texts and of a
  custom command are in bytes too (the schema counts characters).
* A linked variant names an unlinked variant, and its `check` holds only `answer`, without `type` and settings (see below).
* The number of a variant is its position; `index` is ignored.

### Only publication requires (an incomplete or wrong draft imports)

* At least one variant; all variants have the same number of tasks, the same kind, difficulty, check and answer type, and
  hints with the same ids and levels at each position.
* Every task: a name of 3 to 50 characters. A practice task: a difficulty (nothing fills it in), a description, exactly one
  of `answer` and `state`; at most 10 hints, each with text up to 20000 bytes. A theory task: at least one block that shows
  something.
* One fixed value for a flag or a text whose value no device receives.
* Text blocks of one task: at most 200 KiB of documents in all, without `{{...}}` substitutions.
* Item texts of a column are unique regardless of case and edge spaces; ids are UUIDs, no two the same in one answer.
  `accept` spellings are unique after `trim` and `ignore_case`; `pattern` compiles, matches the whole answer and not the
  empty one; a flag value is `ICE{...}` or `template:...`, a template is well-formed.
* `requires` names other tasks of the same variant, practice ones, without a cycle; task keys are unique in a variant.
* A state condition looks at a node device of the variant; `interval` is 5s to 24h, a condition `timeout` 1s to 1m.
* Pictures: PNG, JPEG or WebP up to 5 MB; videos: MP4 or WebM up to 50 MB (checked on save, import and publication).
* A device graph that holds, device settings that fit the device, placeholders that resolve, no secret variable without a
  value; a linked variant differs from its base, has files where the base has them and does not repeat its fixed values.
* An interface name matches `^[a-z][a-z0-9-]{0,14}$` and is not `lo`, `eda` or `accessport`; a MAC address, when given,
  is a unicast 6-byte address, not all zeros and not starting with `0a`.

### The picture of the topology

`topology.visual_render` is optional and written by names: `icons` and `positions` by device, `label_offsets` by
device, `port_label_offsets` by device and port, `canvas` with `width` and `height`. Without the key an update of an
existing module keeps its picture; `{}` clears it.

### Warnings (nothing is refused)

An address written by hand inside 10.128.0.0/9 (the platform gives lab networks from it), a name in `visual_render` that
no device, port or icon has (the entry is kept), and a DHCP interface in a network where no gateway serves DHCP.

### Linked variants

A task of a linked variant has no type and no settings of its own: they are the base's. In `check.answer` it may give
`values` and, of its own, `accept`, `pattern`, `options`, `pairs` or `distractors`, under the limits of any answer.

* A task that lists nothing of its own takes the base's spellings and pattern, options, or pairs and distractors, with the
  same item ids, and follows the base when it changes. An export does not repeat them.
* `values` are never inherited: give them for a flag (absent: a random flag) and for a text whose base uses `values`.
* Own lists replace the base's as a whole: `accept` with `pattern`, `options`, or `pairs` with `distractors`.
* A linked variant must still differ from its base (a value, a list, a file or an image), or it cannot be published.

### Events

An event takes theory tasks and all answer kinds. A task with `check.state` cannot be put on an event yet.
