// The static export in both languages: out/ is Ukrainian, out/en/ is English (NEXT_PUBLIC_LOCALE=en builds with
// basePath /en, see next.config.ts). Every other setting comes from the environment and is the same for both.
import { spawnSync } from "node:child_process"
import { renameSync, rmSync } from "node:fs"
import { join } from "node:path"

const ROOT = join(import.meta.dirname, "..")
const OUT = join(ROOT, "out")
const EN = join(ROOT, "out-en")

function build(locale) {
  const run = spawnSync("next", ["build"], { cwd: ROOT, env: { ...process.env, NEXT_PUBLIC_LOCALE: locale }, stdio: "inherit" })
  if (run.status !== 0) process.exit(run.status ?? 1)
}

rmSync(EN, { recursive: true, force: true })
build("en")
renameSync(OUT, EN)
build("uk")
renameSync(EN, join(OUT, "en"))
