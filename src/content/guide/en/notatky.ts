// Long-form guide content (English): administrator notes.
import { c, field, fieldTable, lines } from "./_h"

export const html = `
<p><strong>What it is.</strong> Notes are not hints. The participant opens hints while solving, while notes are <strong>never</strong> shown: neither in the catalog nor to participants. They hold comments for authors and administrators: what to check and what to watch out for.</p>
${fieldTable([
  [field("Administrator note", "“General” tab"), c("versions[].admin_note"), lines("An internal note on the version.", "What to check before publishing."), lines("Optional.", "Only those with full access see the field.")],
  [field("Note for authors", "“All variants”, the expanded row of a variant"), c("variants[].note"), "An internal note on the variant. Also set for every new variant in the “Add a variant” wizard.", "Optional."],
])}
`
export const lead = "Internal records for authors and administrators."
