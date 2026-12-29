import { describe, expect, it } from "vitest"
import en from "../../../messages/en.json"
import uk from "../../../messages/uk.json"
import { failure, failureText } from "./failure"

const KNOWN: [string, string][] = [
  ["the assistant is unavailable", "unavailable"],
  ["the assistant hit an internal error", "unavailable"],
  ["this stage is not available yet", "stage"],
  ["the pipeline is not available", "stage"],
  ["offload refused", "stage"],
  ["the exploit did not validate", "exploit"],
  ["the task cannot be exported to the import format", "export"],
  ["agree on a task first", "noSpec"],
  ["wait for the current answer", "busy"],
  ["editing existing tasks is not supported", "source"],
  ["could not load the task", "source"],
  ["the archive could not be read", "source"],
  ["the original task's identity is missing", "source"],
  ["the file is too large to edit", "tooLarge"],
  ["no source of models is set", "inferenceNotSet"],
]

describe("assistant failure", () => {
  it.each(KNOWN)("says %j in the page's own words", (text, kind) => {
    expect(failure(text)).toEqual({ key: `exercises.assistant.failure.${kind}`, detail: null })
  })

  it("keeps the service's words for a failure it does not know", () => {
    expect(failure("quota exceeded")).toEqual({ key: "exercises.assistant.failure.other", detail: "quota exceeded" })
  })

  it("has a message in both languages for every kind", () => {
    for (const kind of new Set([...KNOWN.map(([, kind]) => kind), "other"])) {
      const key = `exercises.assistant.failure.${kind}`
      expect(uk).toHaveProperty([key])
      expect(en).toHaveProperty([key])
    }
  })

  it("words the refusals the service names by a code", () => {
    expect(failure(failureText("whatever", "bad_block"))).toEqual({ key: "exercises.assistant.failure.block", detail: null })
    expect(failure(failureText("whatever the service says", "several_variants"))).toEqual({ key: "exercises.assistant.failure.variants", detail: null })
  })
})
