// Long-form guide content (English): hints.
import { c, field, fieldTable, items, lines, ul } from "./_h"

export const html = `
<p><strong>What it is.</strong> Hints belong to a practical task; theory has none. The participant opens them when stuck. The editor and the file describe the same fields: the table gives the label in the editor and the key in ${c("exercise.yaml")} or ${c("exercise.json")}.</p>
${fieldTable([
  [field("Hints", "The “Hints” section; “Add hint”, moving a hint up or down, “Remove hint”"), c("tasks[].hints"), lines("The list of hints of a task.", "The number, order and levels are shared by all variants; the text is set in every variant."), lines("Up to 10 per task.", "At 10 the editor says this is the largest number.")],
  [field("Hint text", "The text field of the hint"), c("tasks[].hints[].text"), "The text the participant sees after opening the hint. The same editor as in the task description.", "Required to publish. Text only."],
  [field("Hint level", "The list next to the hint"), c("tasks[].hints[].level"), lines("How close the hint brings to the solution.", "There is no price in the catalog: the price of a hint is set where the module is used."), items("Allowed values:", `${c("nudge")} “Nudge”: points where to look`, `${c("direction")} “Direction”: names the approach or tool`, `${c("steps")} “Step by step”: gives the steps of the solution`, `${c("near_solution")} “Near solution”: only the doing is left`)],
])}
${ul([
  "Add hints from gentle to direct. Then a participant takes exactly as much help as needed, and the difficulty of the task is kept.",
])}
`
export const lead = "Help in levels: from a nudge to a near solution."
