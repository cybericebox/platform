// Long-form guide content (English): the overview.
import { BRAND, step, ul } from "./_h"

const steps = [
  step(1, "/guide/zavdannia/", "Module", "Name, description, tags, cover and story."),
  step(2, "/guide/variant/", "Variant", "A complete set of conditions. Several variants keep answers from being passed around."),
  step(3, "/guide/pidzavdannia/", "Task", "Practice and theory: text, difficulty, files, order of opening."),
  step(4, "/guide/prapory/", "Answers", "Flag, short text, choice of options and pairs."),
  step(5, "/guide/stan/", "State check", "The laboratory checks the devices itself. Academy only."),
  step(6, "/guide/pidkazky/", "Hints", "Help in levels, from a nudge to a near solution."),
  step(7, "/guide/notatky/", "Notes", "Internal records the participant never sees."),
  step(8, "/guide/infrastruktura/", "Infrastructure", "The laboratory diagram: devices, connections, variables, gateways."),
  step(9, "/guide/prystroi/", "Device setup", "Basic, Network, Ports, Initialization, Service, Access."),
  step(10, "/guide/obrazy/", "Images", "What devices start from and how to add an image."),
  step(11, "/guide/testuvannia/", "Testing", "The “Test” button: run the module as a participant."),
  step(12, "/guide/publikatsiia/", "Publishing and versions", "What is checked, who has access and what an event receives."),
  step(13, "/guide/arkhiv/", "Archive and examples", "Export, import, the check report and a full example."),
]

export const html = `
<h2>How it all fits together</h2>
<p>A <strong>module</strong> is the top level: the name, description and tags of the card in the catalog, plus the cover and story the participant sees before the tasks. Every module has one or more <strong>variants</strong>. A variant is the same module with different data, so that other people's answers do not fit.</p>
<p>Every variant holds <strong>tasks</strong> of two kinds. <strong>Practice</strong> is a step to carry out: the participant answers, or the laboratory checks the result itself. <strong>Theory</strong> is material that is only read: text, pictures, video, files. Alongside there may be <strong>infrastructure</strong>: a laboratory with its own computers and network.</p>
<div class="g-flow" role="img" aria-label="A Module contains a Variant, and a Variant consists of Tasks and Infrastructure">
<div class="g-flow__box"><b>Module</b><span>name, description, tags, cover, story</span></div>
<div class="g-flow__line"></div>
<div class="g-flow__box"><b>Variant</b><span>one complete set of conditions</span></div>
<div class="g-flow__line"></div>
<div class="g-flow__pair">
<div class="g-flow__box"><b>Tasks</b><span>practice and theory</span></div>
<div class="g-flow__tie"><span>work together</span><i></i></div>
<div class="g-flow__box"><b>Infrastructure</b><span>the laboratory the module runs in</span></div>
</div></div>
<h2>Two kinds of modules</h2>
<div class="g-cards">
<div class="g-card"><h3>Without a laboratory</h3><p>Everything needed is in the task text and the attached files. The participant finds the answer in them.</p><p class="g-example">Example: an event log in which signs of tampering must be found.</p><p><a href="/guide/arkhiv/#examples">Full example</a></p></div>
<div class="g-card"><h3>With a laboratory</h3><p>Solving it takes a separate environment with computers and a network. The answer, or the required state, is inside.</p><p class="g-example">Example: a vulnerable website with a flag on its server.</p><p><a href="/guide/infrastruktura/">About the laboratory</a>, <a href="/guide/arkhiv/#examples">full example</a></p></div>
</div>
<h2>Checking a practical task</h2>
${ul([
  "<strong>Answer.</strong> A flag <code>ICE{...}</code>, a short text, one or several answers from a list, or pairs. Works everywhere: in the catalog, in the Academy and at events; at events only flags give points. See <a href=\"/guide/prapory/\">Answers</a>.",
  "<strong>State.</strong> There is nothing to type: the laboratory looks at the devices (a file, a process, a port, a command and so on) and counts the task itself. Academy only, not allowed at events. See <a href=\"/guide/stan/\">State check</a>.",
])}
<h2 id="create">How to create a module</h2>
<p>In the catalog press “Create” (the button is there for those who may create modules). The “New module” window opens.</p>
${ul([
  "<strong>How.</strong> “Create it myself”, “Create with Cyber Brain” or “Import an archive”. “Create with Cyber Brain” is there only when Cyber Brain is connected and you have the right. The step is skipped when one way is available.",
  "<strong>Module.</strong> The name, description, tags and, when there is a choice, “Where to keep it”: the platform catalog or an event.",
  "<strong>First task.</strong> The kind (“Practice” or “Theory”), the name, and for practice the difficulty, a flag and a description if you want, and “Needs infrastructure”. The “Create module” button opens the module in the editor.",
])}
<p>An archive can also be imported without this window: the “Import from an archive” item in the “…” menu of the catalog page. Export produces an archive that can be imported into any ${BRAND} installation. See <a href="/guide/arkhiv/">Archive and examples</a>.</p>
<h2>Who sees a module</h2>
<p>Without a role over the whole catalog or in an event you see only your own modules and those shared with you. Access to a catalog module is given by its author: to people and groups, not to events. See <a href="/guide/publikatsiia/#access">Module access</a>.</p>
<p>The editor and the file fill in the same fields. The tables on the guide pages give the label of a field in the editor and the matching key in the file.</p>
<h2>Editor tabs</h2>
<p>The editor has one row of tabs: <strong>General</strong> · <strong>Variant N</strong> (a drop-down list) · <strong>Tasks</strong> · <strong>Infrastructure</strong>. General applies to the whole module. Tasks and Infrastructure belong to the variant chosen in the list. The list of all variants opens from the same drop-down with the “All variants” item.</p>
<h2>Guide pages</h2>
<ol class="g-steps">${steps.join("")}</ol>
<h2>Besides the steps</h2>
${ul([
  "<a href=\"/guide/pomylky/\">Common errors</a>: import and publishing messages, their causes and fixes.",
  "<a href=\"/guide/rekomendatsii/\">Recommendations</a>: how to make a module interesting, fair and robust.",
])}
`
export const lead = "A module holds variants, and they hold tasks. Below is what it is made of and where to read about each part."
