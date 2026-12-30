// Copies the shared menus into the landing, which keeps them as its own files (see ../src/user-menus/LANDING.md).
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const FILES = ["AccountMenu.tsx", "closeFocus.ts", "InboxButton.tsx", "InboxEmpty.tsx", "inboxModel.ts", "NotificationCard.tsx", "NotificationPopIn.tsx", "user-menus.css"]
const from = resolve(import.meta.dirname, "../src/user-menus")
const to = process.argv[2] && resolve(process.argv[2])
if (!to || !existsSync(join(to, "site.tsx"))) {
  console.error("usage: node ui/scripts/sync-landing-menus.mjs <the landing's src/components/user-menus>")
  process.exit(1)
}

const sums = {}
for (const name of FILES) {
  const text = readFileSync(join(from, name), "utf8").replace(/@(?:host\/components|ui)\/user-menus\//g, "./")
  writeFileSync(join(to, name), text)
  sums[name] = createHash("sha256").update(text).digest("hex")
}
writeFileSync(join(to, "core.sha256.json"), JSON.stringify(sums, null, 2) + "\n")
console.log(`copied ${FILES.length} files to ${to}`)
