// Long-form guide content (English): testing a module in the author's own lab.
import { lines, note, stages, table, terms, ul } from "./_h"

export const html = `
${terms([
  ["“Test”", "A button in the editor header. It runs the module as the participant will see it: tasks, checks, hints and, if there is infrastructure, its own laboratory."],
  ["“View as a participant”", "An item of the “…” menu. The same screen without a laboratory: to reread the texts and check the answers."],
])}
<p>A test before publishing shows that the laboratory starts, answers are counted and the console and web open. A module without infrastructure is tested without a laboratory.</p>
<h2>Before the start</h2>
${stages([
  ["Checking the variant", "The editor first checks the chosen variant."],
  ["Problems", "If the laboratory would not start, the “The test may not start” window lists the reasons. Each has a “Go to” button to the place to fix. If you want, “Start anyway”."],
  ["Start", "The “Start a test” window opens."],
])}
${table(["Element", "What it means"], [
  ["Variant", "The variant the laboratory starts from. Answer values are taken from it. Check every variant separately."],
  ["Test duration", "How long the laboratory lives before it is deleted automatically. The server sets the allowed values and the default. The time can be extended during the test."],
  ["Free resources", "If there is no room, the window says “There are no free resources now.”, shows the nearest free time and offers to book it."],
  ["Buttons", "“Start the test”, “Cancel”. If the laboratory of this module is already running, the header shows “Test running · until …” and an “Open” button."],
])}
<h2>The test screen</h2>
${terms([
  ["Header", "The variant being tested and the number of solved tasks. The “End test” button; the “Laboratory actions” menu has “Extend” (adds time by a step the server sets)."],
  ["Task", "The step as the participant sees it: description, files, answer form (“Check”), hints (“Show the hint”). Locked steps show what they open after."],
  ["Introduction", "When the module has a story, a cover or files, the test opens with the “Introduction” screen; the “To the tasks” button goes on."],
  ["Theory", "Blocks in order; a YouTube or Vimeo video opens as a link in a new tab. Theory does not count in the solved counter."],
  ["Tasks with a state", "The laboratory checks on its own schedule; if allowed, there is “Check now”. Too many requests give a waiting countdown (no more than 3 a minute)."],
  ["The “Devices”, “Diagram” and “For the author” tabs", lines("Device state: “Waiting”, “Starting”, “Initialization”, “Ready”, “Failed”. For initialization the attempt out of 3 is shown. A device with “Start after” shows “Waits for …”, and if that one did not start, “Did not start because … did not start”.", "The laboratory diagram can be opened full screen; “Hide the laboratory” removes the panel.")],
  ["Author data", "The “Author data” switch and the “For the author” tab show what the participant does not see: check results, details and causes of errors. Turn it off to see the module through the participant's eyes."],
])}
<h2>Working with devices</h2>
${ul([
  "“Open … in the browser” opens the web access of a device once it is ready.",
  "“Open the console” opens the console of a device (it needs a “Browser terminal” entry in the “Access” section and a ready device). The console can be opened in a separate tab or next to the description; text can be copied and pasted, files are not transferred through it.",
  "“Open the screen” shows the screen of a virtual machine. Next to it you see whether the guest agent answers and whether the clipboard works.",
  "“Reset the device” returns a device to its initial image: all changes on it are lost. The action is confirmed.",
  "The address of a device in the laboratory is shown while it is running.",
])}
<h2>Connecting through VPN</h2>
<p>If the infrastructure has at least one VPN gateway, the VPN button in the header opens the “VPN connection” window. Without a VPN gateway there is no button.</p>
${stages([
  ["Wait for the laboratory", "The window shows the state and gives the connection file once the laboratory is ready. While it is being prepared, it asks you to try a little later."],
  ["Download the file", "The connection file from the window."],
  ["Turn the connection on", "Import the file into WireGuard and turn it on (or with a terminal command from the folder where the file is)."],
])}
${ul([
  "The file never has to be downloaded again: it covers the whole standard address range, although the networks differ on every start. The server lets you only into your own laboratories.",
  "Do not give the file to others. When you finish, turn the VPN off, and do not delete the file before that.",
])}
<p>Gateways are devices: on the “Devices” and “Diagram” tabs they have their own state. The gateway card on the diagram shows its subnet, DHCP and (for a VPN gateway) the state of reverse connections.</p>
<h2>Finishing</h2>
${note("warn", "<strong>“End test” deletes the laboratory.</strong> With everything changed in it. The networks of the laboratory and web access are no longer reachable. If the time has run out, the laboratory is deleted by itself.")}
<h2>What is worth checking</h2>
${ul([
  "Every variant: the laboratory starts, its answers are counted.",
  "All devices became “Ready” in reasonable time; initialization needed no retries.",
  "The answer really reached the device where the participant looks for it (“Where the answer goes”).",
  "Tasks with a state are counted after the required actions and not before them.",
  "The participant reaches only what you intended (<a href=\"/guide/merezha/#reach\">who reaches whom</a>): try from your computer over VPN and from the devices themselves.",
  "Neighbours answer at the addresses you wrote, and an intermediate device really forwards packets if the module rests on that.",
  "The terminal opens (the image has a shell) and web access responds.",
  "Solving time. Before publishing, check how long various AI models take to solve the module (see “Recommendations”).",
])}
`
export const lead = "Run a module as a participant: choosing the variant and time, the test screen, the console and VPN."
