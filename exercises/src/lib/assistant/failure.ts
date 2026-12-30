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
  [/several variants/, "variants"],
  [/^the module block could not be read/, "block"],
  [/^no source of models is set/, "inferenceNotSet"],
]

/** The codes a failure may carry; each stands for the words the page already knows. */
const CODES: Record<string, string> = {
  unreadable: "the task archive could not be read", not_found: "could not load the task", forbidden: "could not load the task", unknown_subject: "could not load the task",
  upload_failed: "could not load the task", unavailable: "could not load the task", internal: "could not load the task", invalid_request: "could not load the task",
  bad_block: "the module block could not be read",
  inference_not_set: "no source of models is set",
  several_variants: "a task with several variants cannot be edited here yet",
  too_large: "this task is too large to edit here",
}

/** What to keep of a failure: a known code speaks for itself, otherwise the words of the service. */
export function failureText(message: string, code?: string): string {
  return (code && CODES[code]) || message
}

/** The message key of a failure and, for one the page does not know, the words of the service. */
export function failure(text: string): { key: string; detail: string | null } {
  const known = KNOWN.find(([shape]) => shape.test(text))
  return { key: `exercises.assistant.failure.${known?.[1] ?? "other"}`, detail: known ? null : text }
}
