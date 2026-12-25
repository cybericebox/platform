// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

import { toDraftFormValues, toSaveDraftInput } from "@/lib/exerciseSchemas"
import type { Version } from "@/api/exercises/versions"

describe("the placeholders of a story", () => {
  it("travel from the stored version to the saved draft", () => {
    const story = { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "variable", varName: "server" }] }] } }
    const placeholders = [{ Key: "server", Kind: "ip", IPReference: "gateway", Gateway: "attack", LastOctet: 10, ShowMask: false }]
    const version = { AdminNote: "", Narrative: { CoverFileID: null, Story: story, Placeholders: placeholders, Files: [] }, Variants: [] } as unknown as Version
    const saved = toSaveDraftInput(toDraftFormValues(version)).Narrative
    expect(saved?.Placeholders).toEqual(placeholders)
    expect(saved?.Story).toEqual(story)
  })
})
