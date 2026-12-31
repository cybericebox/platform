// Long-form guide content (English): the overview.
import { BRAND, note, stages, step, terms } from "./_h"

const steps = [
  step(1, "/guide/module/", "Module", "Name, description, tags, cover and story."),
  step(2, "/guide/variant/", "Variant", "A complete set of conditions. Several variants keep answers from being passed around."),
  step(3, "/guide/task/", "Task", "Practice and theory: text, difficulty, files, order of opening."),
  step(4, "/guide/answers/", "Answers", "Flag, short text, choice of options and pairs."),
  step(5, "/guide/state-check/", "State check", "The laboratory checks the devices itself. Not for events."),
  step(6, "/guide/hints/", "Hints", "Help in levels, from a nudge to a near solution."),
  step(7, "/guide/notes/", "Notes", "Internal records the participant never sees."),
  step(8, "/guide/infrastructure/", "Infrastructure", "The laboratory diagram: devices, connections, variables, gateways."),
  step(9, "/guide/network/", "Laboratory network", "Perimeter, inner networks, addresses and who reaches whom."),
  step(10, "/guide/examples/", "Laboratory examples", "Thirteen complete examples from one device to several networks."),
  step(11, "/guide/device-setup/", "Device setup", "Basic, Network, Ports, Initialization, Service, Access."),
  step(12, "/guide/images/", "Images", "What devices start from and how to add an image."),
  step(13, "/guide/testing/", "Testing", "The “Test” button: run the module as a participant."),
  step(14, "/guide/publishing/", "Publishing and versions", "What is checked, who has access and what an event receives."),
  step(15, "/guide/archive/", "Archive and examples", "Export, import, the check report and a full example."),
]

export const html = `
<h2>How it all fits together</h2>
<div class="g-flow" role="img" aria-label="A Module contains a Variant, and a Variant consists of Tasks and Infrastructure">
<div class="g-flow__box"><b>Module</b></div>
<div class="g-flow__line"></div>
<div class="g-flow__box"><b>Variant</b></div>
<div class="g-flow__line"></div>
<div class="g-flow__pair">
<div class="g-flow__box"><b>Tasks</b></div>
<div class="g-flow__tie"><span>work together</span><i></i></div>
<div class="g-flow__box"><b>Infrastructure</b></div>
</div></div>
${terms([
  ["Module", "The name, description and tags for the catalog, the cover and story for the participant."],
  ["Variant", "The same module with different data, so that other people's answers do not fit. A module has one or more variants."],
  ["Practice", "A task to carry out. The participant types an answer, or the laboratory checks the result itself."],
  ["Theory", "A task that is only read: text, pictures, video, files."],
  ["Infrastructure", "A laboratory with computers and a network. Not every module has one."],
])}
<h2>Two kinds of modules</h2>
<div class="g-cards">
<div class="g-card"><h3>Without a laboratory</h3><p>Everything needed is in the task text and the attached files. The participant finds the answer in them.</p><p class="g-example">Example: an event log in which signs of tampering must be found.</p><p><a href="/guide/archive/#examples">Full example</a></p></div>
<div class="g-card"><h3>With a laboratory</h3><p>Solving it takes a separate environment with computers and a network. The answer, or the required state, is inside.</p><p class="g-example">Example: a vulnerable website with a flag on its server.</p><p><a href="/guide/infrastructure/">About the laboratory</a>, <a href="/guide/archive/#examples">full example</a></p></div>
</div>
<h2>Checking a practical task</h2>
${terms([
  ["<a href=\"/guide/answers/\">Answer</a>", "The participant types a flag <code>ICE{...}</code> or a short text, chooses options or makes pairs. Works in the catalog and at events; at events only flags give points."],
  ["<a href=\"/guide/state-check/\">State</a>", "The participant types nothing: the laboratory looks at the devices (a file, a process, a port, a command) and counts the task itself."],
])}
${note("warn", "<strong>There is no state at events.</strong> A module with a state check cannot be added to an event. Use answers for competitions.")}
<h2 id="create">How to create a module</h2>
<p>In the catalog press “Create”. The button is there for those who may create modules.</p>
${stages([
  ["How", "“Create it myself”, “Create with Cyber Brain” (when it is connected and you have the right) or “Import an archive”. With a single way there is no such step."],
  ["Module", "The name, description, tags. When there is a choice, also “Where to keep it”: the platform catalog or an event."],
  ["First task", "Practice or theory, the name. For practice also the difficulty, a flag, a description and whether infrastructure is needed."],
])}
<p>The “Create module” button opens the module in the editor.</p>
<p>An archive can be imported without this window too: the “…” menu of the catalog page, “Import from an archive”. An exported archive fits any ${BRAND} installation. More: <a href="/guide/archive/">Archive and examples</a>.</p>
<h2>Who sees a module</h2>
<p>You see your own modules and those shared with you. With a role over the whole catalog or in an event you see more.</p>
<p>Access to a catalog module is given by its author: to people and groups, not to events. More: <a href="/guide/publishing/#access">Module access</a>.</p>
<h2>Editor tabs</h2>
${terms([
  ["General", "The name, description, tags, cover and story. Applies to the whole module."],
  ["Variant N", "At the right on “Tasks” and “Infrastructure” when there are several variants. “All variants” shows them together."],
  ["Tasks", "The tasks of the chosen variant."],
  ["Infrastructure", "The laboratory of the chosen variant."],
])}
<p>Everything in the editor can also be written in a file. In the tables of this guide the key in the file stands under the name of the field.</p>
<h2>Guide pages</h2>
<ol class="g-steps">${steps.join("")}</ol>
<h2>Besides the steps</h2>
${terms([
  ["<a href=\"/guide/common-mistakes/\">Common errors</a>", "Import and publishing messages, their causes and fixes."],
  ["<a href=\"/guide/recommendations/\">Recommendations</a>", "How to make a module interesting, fair and robust."],
])}
`
export const lead = "What a module is made of, how to create one and where to read about each part."
