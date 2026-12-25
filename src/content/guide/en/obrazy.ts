// Long-form guide content (English): device images.
import { c, field, fieldTable, lines, note, pre, table, terms, ul } from "./_h"

export const html = `
<p>The image itself is not part of the module document: the document holds only an image reference or the name of a file in the archive.</p>
<p>For a virtual machine it is <a href="/guide/obrazy/#vm-disk">an image with a disk</a>.</p>
${fieldTable([
  [field("Image", "Device setup → “Basic”; one full-width field, here its text"), c("devices[].image"), "A reference to an image in a registry: nginx:1.27, ghcr.io/org/app:1.0.", lines("A string.", "Import does not check the reference.", "The image is pulled by tag, not by digest, so its content can change (the editor warns).")],
  [field("Image", "The upload icon inside the field"), c("devices[].image.file"), lines("An image as a docker save archive (.tar, .tar.gz).", "In the editor the file is uploaded to the platform image registry, and the field shows “Platform image”.", "In a module file the image is inside the archive itself."), `In the file: ${c("image: {file: images/web.tar}")}.`],
])}
<h2>Rules</h2>
${terms([
  ["Platform", lines("Only linux/amd64 is accepted. An image with another OS or architecture is rejected.", "On Apple Silicon build with <code>--platform linux/amd64</code>.")],
  ["Registry reference", "The field holds <code>nginx:1.27</code> or <code>ghcr.io/org/app:1.0</code>."],
  ["Upload in the editor", lines("A .tar or .tar.gz file up to 10 GiB; the layers are compressed in the browser.", "The image goes into the platform image registry.")],
  ["Image in a module archive", lines("The file is made with <code>docker save -o web.tar</code>.", "An uncompressed .tar (gzip-compressed is rejected).", "Exactly one Docker/OCI format image for linux/amd64, up to 10 GiB; all images of an archive together are also up to 10 GiB.", "The archive is uploaded in parts; import runs in the background and puts the image into the platform image registry, which must be configured.", "All or nothing: until all modules and images are checked, nothing is created.")],
  ["Export", lines("The “With images” option puts device images into the archive (up to 10 GiB).", "Without it the archive holds only image references.", "With images the archive will be very large and take longer to prepare.")],
])}
<h2 id="vm-disk">Virtual machine disk</h2>
<p>A disk is not uploaded as it is. It is packed into an image and then named like any image.</p>
${ul([
  "The root of the image holds the disk in qcow2 format and the file " + c("top") + " with the name of that disk.",
  "Publishing refuses an image that has a start command: it is an application image, not a disk.",
  "Do not put a Windows image with an evaluation licence into a public registry.",
])}
${pre(`FROM scratch
COPY disk.qcow2 /disk.qcow2
COPY top /top          # one line: disk.qcow2`)}
<p>Examples of machines that take such an image: “<a href="/guide/pryklady/">Laboratory examples</a>”.</p>
<h2>What the image runs</h2>
${terms([
  ["Platform image", "Uploaded to the platform registry. The editor knows its start command, user and working directory and shows them as defaults taken from the image."],
  ["Referenced image", "From an external registry. Layers are not pulled while editing; the platform reads the start configuration from the registry at publication: without a key or with the event's registry key."],
])}
${note("warn", "<strong>The registry must give the image configuration.</strong> A device with files, a script, an own command, arguments or ports needs it: the service user is taken from the configuration. A closed registry without an event key, or a different user in amd64 and arm64, and the module cannot be published, even with your own command. Then upload the image to the platform.")}
<h2>Why an image is rejected</h2>
${table(["Reason", "Code", "What it is", "What to do"], [
  ["Compressed", c("gzip"), "The image in the archive is compressed.", "Save it without compression."],
  ["Not an image archive", c("not_tar"), "The file is not an image archive.", "Create it with docker save."],
  ["No image", c("no_image"), "There is no image in the archive.", "Check the file."],
  ["Several images", c("multi_image"), "There is more than one image in the archive.", "Save the image of each device separately."],
  ["Not linux/amd64", c("no_amd64"), "The OS or architecture does not fit.", "Build with --platform linux/amd64."],
  ["Too large", c("too_large"), "The image is over the limit.", "Make the image smaller."],
  ["Checksum mismatch", c("digest_mismatch"), "The content does not match the checksum.", "Save the file again."],
])}
${note("note", "<strong>Image of a linked variant.</strong> A linked variant can replace the image of a single device of the main variant. In the “Basic” section it is marked “This variant's own image” or “As in variant N”; “Back to the image of variant N” brings back the inherited one.")}
`
export const lead = "What devices start from and how to add an image: a registry reference or a file in the archive."
