// @vitest-environment node
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { checkRelease, releaseOf, contentPolicy, HEADERS, hash, headersFile, inlineScripts, pinnedNode, prepare, withPolicy } from "../scripts/cloudflare-assets.mjs"

const env = { NEXT_PUBLIC_DOMAIN: "example.test", NEXT_PUBLIC_CAPTCHA_PROVIDER: "none" }
const page = (body: string) => `<!DOCTYPE html><html><head><meta charSet="utf-8"/><script>${body}</script><script src="/a.js" async=""></script></head><body></body></html>`

let dirs: string[] = []
function exportDir(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), "cf-"))
  dirs.push(dir)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    writeFileSync(path.join(dir, name), text)
  }
  return dir
}
afterEach(() => { dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })); dirs = [] })

describe("cloudflare assets", () => {
  it("reads inline scripts only", () => {
    expect(inlineScripts(page("one()"))).toEqual(["one()"])
    expect(inlineScripts('<SCRIPT>two()</SCRIPT ><script SRC="/a.js">x</script>')).toEqual(["two()"])
  })

  it("is the policy of deploy/csp.sh, without frame-ancestors (a header)", () => {
    const script = readFileSync(path.join(__dirname, "..", "deploy", "csp.sh"), "utf8")
    const template = script.match(/^policy="(.*)"$/m)![1]
    const api = "https://api.example.test"
    const values: Record<string, string> = { script_src: "'self' 'sha256-x'", connect_src: `'self' ${api}`, frame_src: "FRAME" }
    const expected = template.replace(/\$(\w+)/g, (_, name) => values[name]).replace("; frame-ancestors 'none'", "")
    expect(contentPolicy(env, ["'sha256-x'"])).toBe(expected.replace("FRAME", "'none'"))
    expect(HEADERS).toContain("frame-ancestors 'none'")
  })

  it("adds the analytics sources of deploy/csp.sh when analytics is configured", () => {
    const script = readFileSync(path.join(__dirname, "..", "deploy", "csp.sh"), "utf8")
    const policy = contentPolicy({ ...env, NEXT_PUBLIC_GOOGLE_ANALYTICS_ID: "G-TEST" }, [])
    for (const source of script.match(/connect_src="\$connect_src ([^"]+)"/)![1].split(" ")) expect(policy).toContain(source)
    expect(policy).toContain("https://www.googletagmanager.com")
  })

  it("adds the hosts of the chosen bot check, the same as deploy/csp.sh", () => {
    const script = readFileSync(path.join(__dirname, "..", "deploy", "csp.sh"), "utf8")
    for (const provider of ["recaptcha", "turnstile"]) {
      const block = script.slice(script.indexOf(`  ${provider})`)).split(";;")[0]
      const policy = contentPolicy({ ...env, NEXT_PUBLIC_CAPTCHA_PROVIDER: provider, NEXT_PUBLIC_CAPTCHA_SITE_KEY: "k" }, [])
      for (const source of block.match(/https:\/\/[^\s"]+/g)!) expect(policy).toContain(source)
    }
  })

  it("refuses a build without a decided bot check", () => {
    expect(() => contentPolicy({ NEXT_PUBLIC_DOMAIN: "example.test" }, [])).toThrow(/CAPTCHA_PROVIDER/)
    expect(() => contentPolicy({ ...env, NEXT_PUBLIC_CAPTCHA_PROVIDER: "turnstile" }, [])).toThrow(/SITE_KEY/)
  })

  it("sends the headers of deploy/nginx/server.conf", () => {
    const server = readFileSync(path.join(__dirname, "..", "deploy", "nginx", "server.conf"), "utf8")
    const sent = [...server.matchAll(/add_header ([\w-]+) "([^"]+)"/g)]
    expect(sent.length).toBeGreaterThan(0)
    for (const [, name, value] of sent) expect(HEADERS).toContain(`  ${name}: ${value}\n`)
  })

  it("refuses a domain that could break the header", () => {
    expect(() => contentPolicy({ ...env, NEXT_PUBLIC_DOMAIN: 'a.test" x' }, [])).toThrow()
    expect(() => contentPolicy({}, [])).toThrow()
  })

  it("puts the policy before the first script, once", () => {
    const html = withPolicy(page("one()"), "default-src 'self'")
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"))
    expect(() => withPolicy(html, "x")).toThrow()
  })

  it("writes each page its own hashes and the header file", () => {
    const out = exportDir({ "index.html": page("one()"), "en/404.html": page("two()") })
    expect(prepare(out, env)).toBe(2)
    const root = readFileSync(path.join(out, "index.html"), "utf8")
    expect(root).toContain(hash("one()"))
    expect(root).not.toContain(hash("two()"))
    expect(readFileSync(path.join(out, "en/404.html"), "utf8")).toContain(hash("two()"))
    const headers = readFileSync(path.join(out, "_headers"), "utf8")
    expect(headers).toBe(headersFile(env))
    expect(headers.split("\n").every((line) => line.length <= 2000)).toBe(true)
  })

  it("finds the Node pin here or in the folder above", () => {
    const top = exportDir({ "mise.toml": 'node = "26.1.0"\n', "part/package.json": "{}" })
    expect(pinnedNode(path.join(top, "part"))).toBe("26")
    expect(pinnedNode(path.join(__dirname, ".."))).toMatch(/^\d+$/)
  })

  it("knows the newest release by its files, so a merge commit of main counts", () => {
    const dir = exportDir({ "a.txt": "one" })
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" })
    const commit = (text: string) => { writeFileSync(path.join(dir, "a.txt"), text); git("add", "-A"); git("commit", "-qm", text) }
    git("init", "-q")
    commit("one"); git("tag", "v2.9.0")
    commit("two"); git("tag", "v2.10.0"); git("tag", "v2.11.0-rc.1")
    git("commit", "-q", "--allow-empty", "-m", "merge")
    expect(releaseOf(dir).version).toBe("v2.10.0")
    commit("three")
    expect(releaseOf(dir).version).toBeNull()
    expect(checkRelease(dir, {}).version).toBeNull()
  })

  it("builds a shallow clone without tags only with ALLOW_UNRELEASED, and a release of the platform without it", () => {
    const origin = exportDir({ "a.txt": "one" })
    const git = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" })
    git(origin, "init", "-q")
    git(origin, "add", "-A")
    git(origin, "commit", "-qm", "one")
    git(origin, "tag", "id/v9.0.0")
    const clone = () => {
      const dir = exportDir({})
      git(origin, "clone", "-q", "--depth=1", "--no-tags", pathToFileURL(origin).href, dir)
      return dir
    }
    const ci = { WORKERS_CI: "1" }
    const bare = clone()
    expect(() => checkRelease(bare, ci)).toThrow(/is not released/)
    expect(checkRelease(bare, { ...ci, ALLOW_UNRELEASED: "1" }).version).toBeNull()
    git(origin, "tag", "v2.22.0")
    expect(checkRelease(clone(), ci).version).toBe("v2.22.0")
    rmSync(origin, { recursive: true, force: true })
    expect(() => checkRelease(bare, ci)).toThrow(/could not be read/)
    expect(checkRelease(bare, { ...ci, ALLOW_UNRELEASED: "1" }).version).toBeNull()
  })

  it("pins one wrangler", () => {
    const read = (name: string) => readFileSync(path.join(__dirname, "..", name), "utf8")
    const version = read("mise.toml").match(/"npm:wrangler" = "([\d.]+)"/)![1]
    expect(read("package.json")).toContain(`wrangler@${version} deploy`)
  })
})