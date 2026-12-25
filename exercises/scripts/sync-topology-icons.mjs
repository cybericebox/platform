// Copy the backend's list of topology pictograms (the names a document may use in
// visual_render.icons) to src/lib/topology-icons.json. The test of src/lib/topologyIcons.ts
// fails when the picker and the copy differ.
// Run by hand after the backend adds or removes a pictogram:
//   npm run sync:icons                           write the copy
//   npm run sync:icons -- --check                exit 1 if the copy differs
//   npm run sync:icons -- --backend <path>       (default ../backend)
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

const args = process.argv.slice(2)
const backend = resolve(args.includes("--backend") ? args[args.indexOf("--backend") + 1] : "../backend")
const source = readFileSync(`${backend}/internal/model/exercise/topology_icons.json`, "utf8")
const file = "src/lib/topology-icons.json"

if (args.includes("--check")) {
  const same = JSON.stringify(JSON.parse(source)) === JSON.stringify(JSON.parse(readFileSync(file, "utf8")))
  console.log(`${file}: ${same ? "up to date" : "differs from the backend"}`)
  if (!same) process.exit(1)
} else {
  writeFileSync(file, source)
  console.log(`${file}: written`)
}
