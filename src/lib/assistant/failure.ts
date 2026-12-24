// The service words its failures in English, for its log. The page knows the ones that happen and says them in its own
// language; an unknown one is shown as it came under a general line.
const KNOWN: [RegExp, string][] = [
  [/^the assistant (is unavailable|hit an internal)/, "unavailable"],
  [/stage is not available|pipeline is not available|^offload/, "stage"],
  [/did not validate/, "exploit"],
  [/cannot be exported to the import format/, "export"],
  [/^agree on a task/, "noSpec"],
  [/^wait for the current/, "busy"],
  [/^editing existing tasks|^could not load the task|archive could not be read|original task's identity/, "source"],
  [/too large to edit/, "tooLarge"],
]

/** The message key of a failure and, for one the page does not know, the words of the service. */
export function failure(text: string): { key: string; detail: string | null } {
  const known = KNOWN.find(([shape]) => shape.test(text))
  return { key: `exercises.assistant.failure.${known?.[1] ?? "other"}`, detail: known ? null : text }
}
