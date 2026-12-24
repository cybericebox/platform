"use client"

import { useId, useRef, useState, type ReactNode } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { formatBytes } from "@/lib/formatBytes"
import { readTextFile } from "@/lib/textFile"

/**
 * A text field that can be filled from a file: "Choose file" above it (the chosen name and a way to clear it beside),
 * and a file dropped on the field. A file that is refused leaves the field as it was and says why under it.
 */
export function FromFile({ value, onText, maxBytes, accept, convert, disabled, children }: {
  value: string
  onText: (text: string) => void
  maxBytes: number
  accept?: string
  /** What the field takes from the file's text, when it is not all of it. */
  convert?: (text: string, fileName: string) => string
  disabled?: boolean
  /** The field itself. */
  children: ReactNode
}) {
  const t = useT()
  const errorId = useId()
  const input = useRef<HTMLInputElement>(null)
  // the name is shown while the field still holds what the file gave
  const [chosen, setChosen] = useState<{ name: string; text: string } | null>(null)
  const [error, setError] = useState<"binary" | "tooBig">()
  // only the latest choice fills the field
  const reading = useRef(0)
  const fileName = chosen && chosen.text === value ? chosen.name : null

  async function take(file: File) {
    const turn = ++reading.current
    const result = await readTextFile(file, maxBytes)
    if (turn !== reading.current) return
    setError(result.error)
    if (result.error !== undefined) return
    const text = convert ? convert(result.text, file.name) : result.text
    setChosen({ name: file.name, text })
    onText(text)
  }

  if (disabled) return children

  return <div className="space-y-2"
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
    onDrop={(event) => {
      const file = event.dataTransfer.files[0]
      if (!file) return
      event.preventDefault()
      event.stopPropagation()
      void take(file)
    }}>
    <div className="flex min-w-0 items-center gap-2">
      <input ref={input} type="file" accept={accept} tabIndex={-1} aria-hidden="true" className="sr-only" data-from-file
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void take(file) }} />
      <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>{t("admin.files.choose")}</Button>
      <span className={fileName ? "min-w-0 flex-1 truncate text-sm text-foreground" : "min-w-0 flex-1 truncate text-sm text-muted-foreground"}>
        {fileName ?? t("admin.files.none")}
      </span>
      {fileName && <Button type="button" variant="ghost" size="icon" aria-label={t("admin.files.clear", { name: fileName })}
        onClick={() => { setChosen(null); setError(undefined); onText("") }}><X aria-hidden="true" className="h-4 w-4" /></Button>}
    </div>
    <div role="group" aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}>{children}</div>
    {error && <p id={errorId} role="alert" className="text-xs font-medium text-destructive">{t(`admin.files.${error}`, { max: formatBytes(maxBytes) })}</p>}
  </div>
}
