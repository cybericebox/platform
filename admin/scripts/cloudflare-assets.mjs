// Prepares the static export for Cloudflare Workers static assets (wrangler.jsonc). Run after `mise run build`, with the same environment.
// - Content-Security-Policy: a <meta> tag in every page, with the hashes of that page's inline scripts (deploy/csp.sh says why hashes).
//   A _headers line is limited to 2,000 characters and a file to 100 rules, so the hashes cannot go there.
// - out/_redirects: /errors/<id> is the one exported errors page (as deploy/nginx/server.conf).
// - out/_headers: what a <meta> tag cannot say (frame-ancestors) and the other response headers.
// The policy is the one of deploy/csp.sh (tests/cloudflare-assets.test.ts keeps the two equal).
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

// The tsconfig `@/*` alias, so the sources can be imported as they are (as in ../deploy/csp-inline.mjs).
const SRC = new URL("../src/", import.meta.url)
registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier.startsWith("@/") ? new URL(`${specifier.slice(2)}.ts`, SRC).href : specifier, context),
})
const { gtagBootScript } = await import("../src/lib/consent.ts")

const DOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/
// Limits of the platform (Workers static assets).
const HEADER_LINE_LIMIT = 2000

export const hash = (text) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`

/** The text of every inline script of a page (no src, not empty), as csp.sh reads them. */
export function inlineScripts(html) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)]
    .filter(([, attrs, body]) => body !== "" && !/\ssrc=/i.test(attrs))
    .map(([, , body]) => body)
}

/** The policy of deploy/csp.sh without frame-ancestors, which works only as a header. */
export function contentPolicy(env, scriptHashes) {
  const domain = env.NEXT_PUBLIC_DOMAIN ?? ""
  if (domain.length > 253 || !DOMAIN.test(domain)) throw new Error("NEXT_PUBLIC_DOMAIN must be a bare lowercase host name")
  const script = ["'self'", ...scriptHashes]
  const connect = ["'self'", `https://api.${domain}`]
  // The retention settings read the retention file of the installation: its origin, only when the setting is set (as deploy/csp.sh).
  const retention = env.NEXT_PUBLIC_RETENTION_URL ?? ""
  if (retention) {
    const origin = retention.match(/^https:\/\/[^/?]+/)?.[0]
    if (!origin || /[\s;'"]/.test(origin)) throw new Error("NEXT_PUBLIC_RETENTION_URL must be an https URL")
    connect.push(origin)
  }
  if (env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID) {
    script.push("https://www.googletagmanager.com")
    connect.push("https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com", "https://www.google.com/ccm/", "https://*.doubleclick.net")
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ")
}

/** The policy as the first thing after the charset, so it covers every script of the page. */
export function withPolicy(html, policy) {
  if (html.includes('http-equiv="Content-Security-Policy"')) throw new Error("the page already has a policy: build again before this step")
  const anchor = html.match(/<meta charSet="utf-8"\/?>/i) ?? html.match(/<head[^>]*>/)
  if (!anchor) throw new Error("a page without <head>")
  const at = anchor.index + anchor[0].length
  return `${html.slice(0, at)}<meta http-equiv="Content-Security-Policy" content="${policy}">${html.slice(at)}`
}

// Rules apply in the byte order of their patterns, and a header set twice is joined with a comma, so the narrower rule detaches first.
// no-transform: the proxy must not rewrite a page (an injected or changed script would not match its hash).
// The static files are hashed, but not "immutable": a rule also covers the 404 answer for a missing file (seen with wrangler dev), and
// a browser would keep that answer as long as the rule says, also after a rollback brings the file back.
export const HEADERS = `/*
  Content-Security-Policy: frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex, nofollow, noarchive
  ! Cache-Control
  Cache-Control: public, max-age=0, must-revalidate, no-transform

/_next/static/*
  ! Cache-Control
  Cache-Control: public, max-age=600
`

/** One set of headers: every copy of this site is closed to search engines. */
export function headersFile(env) {
  void env // no variable changes the headers of this site
  return HEADERS
}

// A file of that page must not be taken for an id, so it stands first with a rule of its own.
export function redirects(out) {
  const rules = ["", "/en"]
    .filter((prefix) => existsSync(join(out, prefix, "errors", "index.html")))
    .flatMap((prefix) => [`${prefix}/errors/index.txt ${prefix}/errors/index.txt 200`, `${prefix}/errors/:id ${prefix}/errors/ 200`])
  return rules.length ? `${rules.join("\n")}\n` : ""
}

const FINAL_TAG = /^v(\d+)\.(\d+)\.(\d+)$/

/**
 * The commit of the checkout and the newest final release with exactly the same files (null when there is none). Trees are compared,
 * not commits: main holds a release through a merge commit.
 */
export function releaseOf(dir) {
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
  const newest = git("tag", "--list", "v*").split("\n").map((tag) => tag.match(FINAL_TAG)).filter(Boolean)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2] || b[3] - a[3])[0]?.[0]
  const released = newest !== undefined && git("rev-parse", `${newest}^{tree}`) === git("rev-parse", "HEAD^{tree}")
  return { version: released ? newest : null, commit: git("rev-parse", "HEAD") }
}

/**
 * Reads the release tags of the whole platform (vX.Y.Z, not the <part>/vX.Y.Z of the time before the parts were joined).
 * No such tag yet is a normal answer; a git that fails is not.
 */
function fetchReleaseTags(dir) {
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (!git("ls-remote", "--tags", "origin", "refs/tags/v*").trim()) return
  git("fetch", "--depth=1", "origin", "+refs/tags/v*:refs/tags/v*")
}

/**
 * For Cloudflare's own build (Workers Builds sets WORKERS_CI): only the newest release may be built, unless ALLOW_UNRELEASED=1 (a trial
 * on another branch). The result goes to out/version.json, so what is live can be read from the site.
 */
export function checkRelease(dir, env) {
  const allowed = env.ALLOW_UNRELEASED === "1"
  if (env.WORKERS_CI) {
    // The clone of the build may have no tags.
    try {
      fetchReleaseTags(dir)
    } catch (error) {
      const reason = String(error.stderr || error.message).trim()
      if (!allowed) throw new Error(`the release tags could not be read, nothing is deployed: ${reason}`, { cause: error })
      console.warn(`[cloudflare] the release tags could not be read, going on (ALLOW_UNRELEASED=1): ${reason}`)
    }
  }
  const release = releaseOf(dir)
  if (env.WORKERS_CI && !release.version && !allowed) {
    throw new Error(`${release.commit} is not released (its files are not those of the newest tag vX.Y.Z): nothing is deployed (ALLOW_UNRELEASED=1 is for a trial branch only)`)
  }
  return release
}

export function prepare(out, env) {
  if (!existsSync(join(out, "index.html"))) throw new Error(`${out} has no export: run the build first`)
  // Scripts the client creates at run time are in no page: their hashes go into every policy.
  const runtime = env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID ? [hash(gtagBootScript(env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID))] : []
  const pages = readdirSync(out, { recursive: true }).filter((name) => name.endsWith(".html"))
  for (const name of pages) {
    const file = join(out, name)
    const html = readFileSync(file, "utf8")
    const hashes = [...new Set([...runtime, ...inlineScripts(html).map(hash)])]
    writeFileSync(file, withPolicy(html, contentPolicy(env, hashes)))
  }
  if (headersFile(env).split("\n").some((line) => line.length > HEADER_LINE_LIMIT)) throw new Error("a header line is over the limit")
  writeFileSync(join(out, "_headers"), headersFile(env))
  const rules = redirects(out)
  if (rules) writeFileSync(join(out, "_redirects"), rules)
  else rmSync(join(out, "_redirects"), { force: true })
  return pages.length
}

/** The major Node version of mise.toml: of this folder, or of the one above when this folder is a part of a larger repository. */
export function pinnedNode(root) {
  for (const dir of [root, join(root, "..")]) {
    const file = join(dir, "mise.toml")
    const major = existsSync(file) ? readFileSync(file, "utf8").match(/^node = "(\d+)\./m)?.[1] : undefined
    if (major) return major
  }
  throw new Error("no Node version in mise.toml")
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = join(import.meta.dirname, "..")
  const out = join(root, "out")
  // The Node version is pinned in mise.toml; Cloudflare's build takes it from the build variable NODE_VERSION.
  const node = pinnedNode(root)
  if (process.env.WORKERS_CI && process.versions.node.split(".")[0] !== node) throw new Error(`set the build variable NODE_VERSION to the Node of mise.toml (major ${node})`)
  writeFileSync(join(out, "version.json"), `${JSON.stringify(checkRelease(root, process.env))}\n`)
  console.log(`[cloudflare] ${prepare(out, process.env)} pages, _headers and the policy written to out/`)
}