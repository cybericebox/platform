// Long-form guide content (English): the answer check (flag or text).
import { c, field, fieldTable, items, lines, note, pre, table, ul } from "./_h"

export const html = `
<p><strong>What it is.</strong> In the “Check” section of a practical task the list chooses the kind: <strong>Flag</strong>, <strong>Short text</strong>, <strong>One answer</strong>, <strong>Several answers</strong>, <strong>Matching</strong> or <strong>State</strong>. Everything except state is an answer the participant gives: they type a value, choose from ready ones or make pairs. State is described on the “<a href="/guide/stan/">State check</a>” page. There is exactly one check per task, and its kind is the same in all variants. The platform compares the answer itself.</p>
<p>An answer is counted only on an exact match with the value assigned to the variant or to the participant's laboratory. Without a typed value it is never counted.</p>
<h2>Flag and short text</h2>
${table(["", "Flag", "Short text"], [
  ["What the participant types", "A value of the form " + c("ICE{...}") + ". There are no other forms of flag.", "A word or phrase in free form, without the " + c("ICE{}") + " wrapper."],
  ["Rules for a value", "At least one character inside the braces, without spaces, control characters, “{” and “}”.", lines("Two ways: “The same for everyone” (accepted spellings and/or a regular expression) and “Separate values”.", "Up to 256 characters, without control characters. Up to 100 values.")],
  ["Extra parameters", "None.", lines("“Ignore case”: off by default.", "“Trim spaces”: on by default: spaces at the ends are dropped.")],
  ["Hint in the input field", "Up to 100 characters.", "Up to 100 characters."],
])}
<p>There are no false (decoy) flags: anything that does not look like ${c("ICE{...}")} is “Short text”.</p>
<h2>Values</h2>
<p>For a flag and for text with “Separate values”. Every value has a kind: “Fixed” or “By pattern”.</p>
${table(["Way", "What comes out"], [
  ["One fixed value", "All participants get it."],
  ["Several values", "One of them is assigned to each laboratory instance."],
  ["“By pattern”", "A new value is created from the pattern for every participant."],
  ["Empty (Flag only)", "A random flag is created for every instance."],
])}
${note("warn", "<strong>Several values, a pattern and a random flag must be passed into the laboratory.</strong> Otherwise the participant cannot learn which value is theirs. If the answer does not reach the laboratory, leave one value. The editor checks this and asks you to pass several values or a pattern into the laboratory.")}
<h3>Pattern grammar</h3>
<p>A flag pattern is written like this: ${c("ICE{\\d\\d[A-C]}")} (an example value is ICE{47B}). For text the pattern is written without “ICE{}”. At least one random position is needed.</p>
${table(["Notation", "Meaning"], [
  [c("\\d"), "a digit 0–9"],
  [c("\\l"), "a lower case Latin letter a–z"],
  [c("\\u"), "an upper case Latin letter A–Z"],
  [c("[A-Ce]"), "a set: ranges and single characters, one character per position"],
  [c("[\\d^13]"), "a set with exclusion: digits without 1 and 3"],
  [c("{n}"), `repeats the previous element n times, n from 1 to 64: ${c("[a-f0-9]{16}")}`],
  [c("\\[ \\] \\\\"), "literal “[”, “]”, “\\”"],
])}
<p>Spaces, control characters, “{” and “}” are not allowed inside a flag pattern. A generated flag has no curly braces inside.</p>
<h2>The same answer for everyone (text)</h2>
<p>Nothing needs to be passed into the laboratory for the participant: everything you list is counted. You need accepted spellings, a regular expression, or both. There are no values (${c("values")}) then.</p>
${fieldTable([
  [field("Accepted spellings", "“Add a spelling”"), c("tasks[].check.answer.accept"), "Each of them is counted.", "Up to 20, each up to 256 characters, no duplicates and no " + c("{{") + "."],
  [field("Regular expression", "Below the spellings"), c("tasks[].check.answer.pattern"), "The answer must match the expression in full.", "RE2 syntax, up to 256 characters, does not match an empty string."],
])}
<h2>Choice of options and pairs</h2>
<p>The participant sees the options and columns shuffled. The platform decides whether an answer is right; correctness does not reach the participant's page.</p>
${fieldTable([
  [field("Answer options", "“One answer” or “Several answers”; “Add an option”"), c("tasks[].check.answer.options"), "Ready answers; the correct ones are marked.", lines("From 2 to 10, each up to 500 characters, no duplicates.", "One answer: exactly one correct. Several: at least one, but not all.", "In the file: " + c("{text, correct}") + ".")],
  [field("Pairs", "“Matching”; “Add a pair”"), c("tasks[].check.answer.pairs"), "On the left what is being matched, on the right its pair.", lines("From 2 to 10 pairs, an item up to 200 characters, no duplicates within a column.", "In the file: " + c("{left, right}") + ".")],
  [field("Extra items on the right", "“Add an extra option”"), c("tasks[].check.answer.distractors"), "Items of the right column without a pair.", "No more than 12 on the right together with the pairs."],
])}
${pre(`check:
  answer:
    type: match
    pairs:
      - {left: "22", right: SSH}
      - {left: "80", right: HTTP}
    distractors:
      - {text: FTP}`)}
<p>The new kinds of answer are written in a file with ${c("schema: cib-exercise/2.0")}.</p>
<h2>Where the answer goes</h2>
<p>For a flag and for text with “Separate values” there is a “Where the answer goes” block under the values. It is read only: it lists the places on devices (a device and a file, an environment variable or a script) that receive this value. Each place is a link to the device setup. If the answer goes nowhere, the block says so and offers the “Set up in a device” link.</p>
<p>The passing itself is set in the device, not here. In any text field of the device setup (an environment variable value, file content, a script) the answer is inserted with the “Insert a value” button, as “Answer to …” with the task name. In the file it is written as ${c("{{task.<key>}}")}.</p>
${pre(`bootstrap:
  files:
    - path: /srv/secret/flag.txt
      content: "{{task.secret}}"
      mode: "0400"`)}
<p>There is no separate “pass the flag” mechanism: the value is an ordinary placeholder in the place where it is needed. More: “<a href="/guide/prystroi/">Device setup</a>”.</p>
<h2>Fields</h2>
${fieldTable([
  [field("Kind of check", "The list in the “Check” section"), c("tasks[].check.answer.type"), "Which answer the participant gives.", items("Allowed values:", `${c("flag")}: always ${c("ICE{...}")}`, `${c("text")}: free form`, `${c("one")}: one of the ready ones`, `${c("many")}: several of the ready ones`, `${c("match")}: pairs`)],
  [field("Values", "“Check” section; “Add value”"), c("tasks[].check.answer.values"), "The correct answers.", items("Ways to write them:", "one value", "several values", `${c("template:<pattern>")}`, "no key (Flag only): a random flag")],
  [field("Kind of value", "Next to the value: “Fixed” / “By pattern”"), `${c("template:")}`, "Fixed is the same for everyone. By pattern is new for each.", "In the file a pattern starts with " + c("template:") + "."],
  [field("Hint in the input field", "“Check” section"), c("tasks[].check.answer.input_hint"), "An example in the answer field: a hint about the form of the answer. It is not the correct value.", "Up to 100 characters. For both kinds."],
  [field("Ignore case", "“Text” only"), c("tasks[].check.answer.ignore_case"), "Comparison without regard to upper and lower case.", "false by default. An error for Flag."],
  [field("Trim spaces", "“Text” only"), c("tasks[].check.answer.trim"), "Spaces at the start and end of an answer are ignored.", "true by default. An error for Flag."],
])}
${note("warn", `<strong>A note on YAML.</strong> Quote a value that contains “ #” (a space before #). Write patterns with the “\\” character in <em>single</em> quotes: in double quotes “\\d” is an error.`)}
${ul([
  "A linked variant has its own values; they do not repeat those of the main variant and of its other linked variants. Lists of options, pairs and spellings without own ones are taken from the main variant.",
  "A task with an answer may have no laboratory or files at all: it is an ordinary question.",
  "A module with an answer can be connected to an event. At an event only tasks with a flag give points; others are done without points. A module with “State” cannot be connected to an event.",
])}
`
export const lead = "Flag, short text, choice of options and pairs: how to set the right answer and pass the value into the laboratory."
