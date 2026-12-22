import { describe, expect, it } from "vitest"

import { inheritedLists, withInheritedLists } from "./linkedVariants"

const variant = (answer: object) => ({ Tasks: [{ Check: { Answer: answer as { Type?: string; Values?: string[]; Accept?: string[]; Pattern?: string; Options?: unknown[] } } }] })

describe("what a linked variant takes from its base", () => {
  type Spelled = { Type: string; Values?: string[]; Accept?: string[]; Pattern?: string }
  const spelled: Spelled = { Type: "text", Values: [], Accept: ["ARP"], Pattern: "" }

  it("takes spellings when it lists nothing of its own", () => {
    expect(inheritedLists<Spelled>({ Type: "text", Values: [], Accept: [""], Pattern: "" }, spelled)).toEqual({ Accept: ["ARP"], Pattern: "" })
  })
  it("keeps its own values, spellings or pattern", () => {
    for (const own of [{ Values: ["a"] }, { Accept: ["a"] }, { Pattern: "a" }]) expect(inheritedLists<Spelled>({ Type: "text", ...own }, spelled)).toBeNull()
  })
  it("never takes values", () => {
    expect(inheritedLists({ Type: "flag", Values: [] }, { Type: "flag", Values: ["ICE{a}"] })).toBeNull()
  })
  it("writes options into the tasks as copies, leaving the variant alone", () => {
    const base = variant({ Type: "one", Options: [{ ID: "o1" }] })
    const linked = variant({ Type: "one", Options: [] })
    const shown = withInheritedLists(linked, base)
    expect(shown.Tasks[0].Check.Answer.Options).toEqual([{ ID: "o1" }])
    expect(shown.Tasks[0].Check.Answer.Options).not.toBe(base.Tasks[0].Check.Answer.Options)
    expect(linked.Tasks[0].Check.Answer.Options).toEqual([])
    expect(withInheritedLists(linked, undefined)).toBe(linked)
  })
})
