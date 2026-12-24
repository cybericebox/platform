// Long-form guide content (English): recommendations for a good module.
import { ul } from "./_h"

export const html = `
<h2>Three rules of a good module</h2>
<p><strong>A story with a twist.</strong> Build the task text as a short story with characters and an unexpected turn: it raises engagement and motivates people to reach the end.</p>
<p><strong>Solvable by a person.</strong> At every step there must be noticeable clues pointing to the next one (a name, an unusual detail, a recurring motif). The solution must rest on analysis, not on brute force.</p>
<p><strong>Testing one's own skills in the presence of AI tools.</strong> Using such tools is acceptable. The techniques below guarantee nothing, but they raise the chance that the solution needs one's own skills and independent analysis.</p>
<h3>What makes automatic solving harder</h3>
${ul([
  "Ukrainian speech and text (dialects, mixed speech, pronunciation, cultural references) are harder to parse automatically than English-language templates.",
  "A hidden regularity that can be recovered only by watching the behaviour of the system, not from code or a description.",
  "Multi-step chains in the laboratory where every next step depends on the result of the previous one (the state of the environment changes).",
  "Own formats or protocols made for the module, with no public description.",
  "Handwritten or analogue artefacts (notes in a photo, hand-drawn diagrams) and context specific to Ukrainian realities.",
])}
<h3>What does little</h3>
${ul([
  "An answer in the structure of a file (EXIF, XML, PDF revisions, FAT): automatic tools check such places first.",
  "Standard encodings and simple ciphers (Base64, ROT13, Caesar cipher, single-byte XOR): they are recognised automatically.",
  "Known vulnerabilities with public attack examples.",
  "Steganography with standard tools and default parameters.",
  "An answer that a simple pattern search over the data or the network finds.",
])}
<p>Before publishing, check how long various AI models take to solve the module.</p>
<h2>Answers and variants</h2>
${ul([
  "If variants would differ only in the answer, and it goes into the laboratory, do not make variants: give the task several values or “By pattern”.",
  "A flag only in the <code>ICE{...}</code> format; any other typed value is “Short text”. Do not make decoy flags.",
  "Do not write the answer in the description and do not put it into a file the participant gets with the task.",
])}
<h2>State check</h2>
${ul([
  "Prefer the built-in conditions (“File”, “Port”, “Process”, “Service request” and the others). “Command” is only for what the built-in conditions cannot say.",
  "Do not write answers, flags or secrets in “Command”: a participant with root rights can read the script while it runs. Put values to compare against into expectations with a placeholder.",
  "Do not give “Command” a user with higher rights without need: such a command may execute a file the participant has changed.",
  "Do not rely on any condition against a participant with root rights in the device: they can create the state by hand. Let creating the state be the solution, or accept that it can be bypassed.",
  "Meant for the Academy: modules with a state cannot be connected to events.",
])}
<h2>Laboratory</h2>
${ul([
  "A participant always sees environment variable values inside the device. Put what they must not know into the image.",
  "Pass the answer with a file or an initialization script, not with an environment variable. Keep a licence key in a secret variable.",
  "Do not add a “Browser terminal” to devices of modules meant for events.",
  "Turn on “Allow reverse connections” only when the solution needs a callback to the participant.",
  "Do not set a resource size bigger than needed: above the limit without approval the module cannot be published.",
])}
<h2>Hints and notes</h2>
${ul([
  "Order hints by growing help, from “Nudge” to “Near solution”: stepped help lets people take only what they need and keeps the difficulty.",
  "In the notes of a version and a variant write for authors and administrators what to check before publishing and where.",
])}
<h2>Before publishing and at an event</h2>
${ul([
  "Run “Test” for every variant and go through the module in full.",
  "Do not change a module while an event that uses it is running.",
])}
`
export const lead = "How to make a module interesting, fair and robust."
