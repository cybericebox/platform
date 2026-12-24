// A language switch changes the texts in place, so a component that shows text must be rendered again by it: it takes t
// from useT(), or calls useLang() when its text comes from a helper. A component that calls the imported t() without
// either keeps the old language until something else renders it.
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

const SRC = join(__dirname, "..")
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(join(dir, e.name)) : /(?<!\.test)\.tsx$/.test(e.name) ? [join(dir, e.name)] : [])

// The root layout is a server component: its texts are those of the build. The shared user menus take t from site.tsx.
const SKIP = /app\/layout\.tsx$|components\/user-menus\/(?!site)/

function silent(path: string, text: string): string[] {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const nameOf = (fn: ts.FunctionLikeDeclaration) =>
    fn.name?.getText(file) ?? (ts.isVariableDeclaration(fn.parent) ? fn.parent.name.getText(file) : "")
  const visit = (node: ts.Node, component: string, subscribed: boolean) => {
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      const name = nameOf(node as ts.FunctionLikeDeclaration)
      if (!component && /^[A-Z][A-Za-z0-9]*[a-z]/.test(name)) {
        component = name
        subscribed = /\b(useT|useLang)\(\)/.test(node.body.getText(file))
      }
    }
    if (component && !subscribed && ts.isCallExpression(node) && /^(t|tPlural|tRich)$/.test(node.expression.getText(file))) {
      found.push(component)
    }
    ts.forEachChild(node, (child) => visit(child, component, subscribed))
  }
  visit(file, "", false)
  return [...new Set(found)]
}

describe("components follow a language switch", () => {
  it("none shows text without subscribing to the language", () => {
    const offenders = files(SRC).filter((f) => !SKIP.test(f)).flatMap((f) => silent(f, readFileSync(f, "utf8")).map((name) => `${f.slice(SRC.length + 1)}: ${name}`))
    expect(offenders).toEqual([])
  })

  it("every file that subscribes is a client file (a server page may render it)", () => {
    const server = files(SRC).filter((f) => {
      const text = readFileSync(f, "utf8")
      return /\b(useT|useLang)\(\)/.test(text) && !/["']use client["']/.test(text)
    })
    expect(server).toEqual([])
  })
})
