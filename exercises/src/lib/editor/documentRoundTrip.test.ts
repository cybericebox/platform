import { describe, expect, it, vi } from "vitest"

const answer = vi.hoisted(() => ({ value: null as unknown }))
vi.mock("@/api/client", async (original) => ({ ...(await original<typeof import("@/api/client")>()), apiGet: async () => answer.value }))

import fixture from "./__fixtures__/exampleModule.api.json"
import { getDraft, type VariantDTO } from "@/api/exercises/versions"
import { draftSchema, toDraftFormValues, toSaveDraftInput } from "@/lib/exerciseSchemas"

type Change = [path: string, sent: unknown, back: unknown]

/** Every leaf that differs; a missing key is undefined. */
function diff(sent: unknown, back: unknown, path = ""): Change[] {
  if (Object.is(sent, back)) return []
  const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null
  if (object(sent) && object(back) && Array.isArray(sent) === Array.isArray(back)) {
    return [...new Set([...Object.keys(sent), ...Object.keys(back)])].flatMap((key) => diff(sent[key], back[key], path ? `${path}.${key}` : key))
  }
  return [[path, sent, back]]
}

async function roundTrip() {
  answer.value = { ID: "v", ExerciseID: "e", Status: "draft", ...structuredClone(fixture) }
  const form = toDraftFormValues(await getDraft("e"))
  return { form, sent: toSaveDraftInput(form) }
}
import { draftIssues } from "@/lib/editor/issues"
import { syncLinkedVariants } from "@/lib/linkedVariants"
import { topologyIconFor } from "@/lib/topologyIcons"

/*
 * Round trip of the richest hand-written document, the backend's internal/useCase/exercise/example/exercise.yaml, through
 * the editor: the fixture is what the API answers for that file after an import (made by the backend's own code from
 * origin/develop 6b06235d7: parse, ids as a save gives them, linked variants, response DTOs), the editor loads it into its
 * form and builds the save request. The lists below are what the editor changes today. They record behaviour, not intent:
 * when a gap is closed, its line goes.
 */

/** Same meaning on the server, written another way. */
const REWRITTEN: [pattern: RegExp, meaning: string][] = [
  [/\.ShowMask$/, "false is sent or left out"],
  [/\.Placeholders\.\d+\.Access$/, "access http is the default"],
  [/\.Access\.\d+\.Protocol$/, "protocol http is the default"],
  [/\.(Attachments|Hints|Placeholders)$/, "an empty list is sent or left out"],
  [/\.Check\.Answer\.Trim$/, "trim is on when absent"],
  [/\.Profile$/, "profile container is the default"],
  [/\.System$/, "system linux is the default"],
  [/\.Hardware$/, "hardware fast is the default"],
  [/\.HasValue$/, "a response-only key"],
  [/\.DHCP$/, "a gateway always sends DHCP"],
  [/\.Tasks\.4\.(Difficulty|Check)$/, "a theory task has neither"],
]

const response = () => structuredClone(fixture) as unknown as { AdminNote: string; ExpectedMinutes: number; Narrative: unknown; Variants: VariantDTO[] }

describe("a hand-written module opened and saved by the editor", () => {
  it("passes the editor's validation", async () => {
    answer.value = { ID: "v", ExerciseID: "e", Status: "draft", ...response() }
    const result = draftSchema.safeParse(toDraftFormValues(await getDraft("e")))
    expect(result.error?.issues ?? []).toEqual([])
  })

  it("changes nothing but the way defaults are written", async () => {
    const { sent } = await roundTrip()
    const { AdminNote, ExpectedMinutes, Narrative, Variants } = response()
    const changes = diff({ AdminNote, ExpectedMinutes, Narrative, Variants }, sent)
    expect(changes.filter(([path]) => !REWRITTEN.some(([pattern]) => pattern.test(path)))).toEqual([])
  })
})

async function open(body: ReturnType<typeof response>) {
  answer.value = { ID: "v", ExerciseID: "e", Status: "draft", ...structuredClone(body) }
  return toDraftFormValues(await getDraft("e"))
}

async function save(change: (body: ReturnType<typeof response>) => void) {
  const body = response()
  change(body)
  return toSaveDraftInput(await open(body))
}

describe("a linked variant that gives a short text its own way", () => {
  const directions = [
    ["its own value under a base that lists spellings", { Type: "text", Accept: ["ARP"] }, { Type: "text", Values: ["own"] }],
    ["its own spellings under a base with a value per team", { Type: "text", Values: ["base"] }, { Type: "text", Accept: ["own"], Pattern: "(?i)own" }],
  ] as const

  it.each(directions)("keeps %s through saves and a rebuild from the base", async (_, base, own) => {
    const body = response()
    body.Variants[0].Tasks[6].Check = { Answer: structuredClone(base) as never }
    body.Variants[1].Tasks[6].Check = { Answer: structuredClone(own) as never }
    const form = await open(body)
    const first = toSaveDraftInput(form)
    expect(first.Variants[1].Tasks[6].Check?.Answer).toEqual(own)
    // What a base edit does to the linked variants before the next save.
    expect(toSaveDraftInput({ ...form, Variants: syncLinkedVariants(form.Variants) }).Variants[1].Tasks[6].Check?.Answer).toEqual(own)
    const again = toSaveDraftInput(await open({ ...body, Variants: first.Variants }))
    expect(again.Variants[1].Tasks[6].Check?.Answer).toEqual(own)
  })

  it("follows the base while it has nothing of its own", async () => {
    const form = await open(response())
    expect(form.Variants[1].Tasks[6].Check.Answer.Mode).toBe(form.Variants[0].Tasks[6].Check.Answer.Mode)
    expect(form.Variants[1].Tasks[6].Check.Answer.Mode).toBe("accept")
  })
})

describe("what the editor changes in a file that the example does not exercise", () => {
  it("renumbers the variants by position", async () => {
    const sent = await save((body) => { body.Variants[0].Index = 7 })
    expect(sent.Variants[0].Index).toBe(1)
  })

  it("leaves a practice task without a difficulty without one, and asks for it before publishing", async () => {
    const body = response()
    for (const variant of body.Variants) delete variant.Tasks[0].Difficulty
    const form = await open(body)
    expect(draftSchema.safeParse(form).success).toBe(true)
    expect(toSaveDraftInput(form).Variants[0].Tasks[0]).not.toHaveProperty("Difficulty")
    expect(draftIssues(form).map((issue) => issue.path.join("."))).toContain("Variants.0.Tasks.0.Difficulty")
  })

  it("keeps a schema picture written by device name and shows none of it", async () => {
    const byName = { icons: { web: "database" }, positions: { web: { x: 0.5, y: 0.5 } } }
    const sent = await save((body) => { body.Variants[0].Topology.VisualRender = byName })
    expect(sent.Variants[0].Topology.VisualRender).toEqual(byName)
    const web = sent.Variants[0].Topology.Devices!.find((device) => device.Name === "web")!
    expect(topologyIconFor({ ID: web.ID!, Type: "node" }, sent.Variants[0].Topology.VisualRender!)).toBe("host")
  })
})
