"use client"

import { useEffect, useState } from "react"
import { getImportExampleDocument, type ImportExampleDocument } from "@/api/exercises/archive"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { useLang, useT } from "@/i18n/useT"
import { exerciseErrorCode, exerciseErrorMessage } from "@/lib/exerciseErrors"
import { CopyButton } from "./CopyButton"

export type ExamplesState = { kind: "loading" } | { kind: "error"; cause: unknown } | { kind: "ready"; document: ImportExampleDocument }

/** The server's examples, asked for once per page and only when the page has a place for one. */
export function useLabExamples(wanted: boolean): { state: ExamplesState; retry: () => void } {
  const [state, setState] = useState<ExamplesState>({ kind: "loading" })
  const [attempt, setAttempt] = useState(0)
  // the server writes the examples in the language of the reader, so a switch asks again
  const lang = useLang()
  useEffect(() => {
    if (!wanted) return
    let active = true
    getImportExampleDocument()
      .then((document) => { if (active) setState({ kind: "ready", document }) })
      .catch((cause) => { if (active) setState({ kind: "error", cause }) })
    return () => { active = false }
  }, [wanted, attempt, lang])
  return { state, retry: () => { setState({ kind: "loading" }); setAttempt((n) => n + 1) } }
}

/** One complete module file of the guide's laboratory examples, with a copy button. */
export function LabExample({ name, state, onRetry }: { name: string; state: ExamplesState; onRetry: () => void }) {
  const t = useT()
  const file = `${name}.yaml`
  const text = state.kind === "ready" ? state.document.Examples?.find((e) => e.Name === name)?.Text : undefined
  return <div className="g-code">
    <div className="g-code__bar">
      <span className="g-code__label">{file}</span>
      {text && <CopyButton text={text} label={t("exercises.guide.copy")} ariaLabel={t("exercises.guide.copyActive", { format: file })} />}
    </div>
    {text && <pre tabIndex={0}>{text}</pre>}
    {state.kind === "loading" && <LoadingArea compact label={t("exercises.guide.examples.loading")} />}
    {state.kind === "error" && <LoadError className="h-full"
      message={exerciseErrorCode(state.cause) !== null ? exerciseErrorMessage(state.cause) : t("exercises.guide.examples.error")}
      error={state.cause} onRetry={onRetry} />}
  </div>
}
