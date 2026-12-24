// Long-form guide content (English): device images.
import { c, field, fieldTable, lines, note, pre, table, ul } from "./_h"

export const html = `
<p><strong>What it is.</strong> A device starts from an image. For a virtual machine it is <a href="/guide/obrazy/#vm-disk">an image with a disk</a>. The “Image” field is in the device settings, “Basic” section: it is one full-width text field, and file upload is an icon inside it. The image itself is not part of the module document: the document holds only an image reference or the name of a file in the archive.</p>
${fieldTable([
  [field("Image", "Device setup → “Basic”; text in the field"), c("devices[].image"), "A reference to an image in a registry: nginx:1.27, ghcr.io/org/app:1.0.", lines("A string.", "Import does not check the reference.", "The image is pulled by tag, not by digest, so its content can change (the editor warns).")],
  [field("Image", "The same row; upload icon"), c("devices[].image.file"), lines("An image as a docker save archive (.tar, .tar.gz).", "In the editor the file is uploaded to the platform image registry, and the field shows “Platform image”.", "In a module file the image is inside the archive itself."), `In the file: ${c("image: {file: images/web.tar}")}.`],
])}
<h2>Rules</h2>
${ul([
  "<strong>Platform.</strong> Only linux/amd64 is accepted. An image with another OS or architecture is rejected. On Apple Silicon build with <code>--platform linux/amd64</code>.",
  "<strong>Registry reference.</strong> The field holds <code>nginx:1.27</code> or <code>ghcr.io/org/app:1.0</code>.",
  "<strong>Upload in the editor.</strong> A .tar or .tar.gz file up to 10 GiB; the layers are compressed in the browser. The image goes into the platform image registry.",
  "<strong>Image in a module archive.</strong> The file is made with <code>docker save -o web.tar</code>. It must be an uncompressed .tar (gzip-compressed is rejected) with exactly one Docker/OCI format image for linux/amd64, up to 10 GiB (all images of an archive together are also up to 10 GiB). Import puts the image into the platform image registry, which must be configured, runs in the background, and the archive is uploaded in parts. All or nothing: until all modules and images are checked, nothing is created.",
  "<strong>Export.</strong> The “With images” option puts device images into the archive (up to 10 GiB). Without it the archive holds only image references. The archive will be very large and take longer to prepare.",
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
<h2>What the image runs</h2>
<p>For a platform image (uploaded to the platform registry) the editor knows its start command, user and working directory and shows them as defaults taken from the image. For an image referred to in an external registry the platform does not know this: it is not pulled while editing. If such a device has initialization (files or a script), give your own “Service command” in the “Service” section, otherwise the start is rejected with the name of the device.</p>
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
