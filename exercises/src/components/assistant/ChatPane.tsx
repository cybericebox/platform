"use client"

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { ArrowUp, Check, Copy, Paperclip, Square, X } from "lucide-react"
import type { Attachment, Idea } from "@/api/assistant/types"
import { Button } from "@/components/ui/button"
import { EmptyPicture } from "@ui/state-pictures/StatePicture"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { Segmented } from "@/components/ui/segmented"
import { LoadingArea, Spinner } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { categoryName } from "@/lib/assistant/category"
import { FailureNote } from "./FailureNote"
import type { ChatMessage } from "@/lib/assistant/session"
import { cn } from "@/utils/cn"
import { Markdown } from "./Markdown"
import { IdeasLoading } from "./IdeasMark"

/** The longest message the field accepts. */
export const MESSAGE_LIMIT = 4000
/** The largest file and the most files a conversation takes; the service enforces its own limits as well. */
export const ATTACH_LIMIT_BYTES = 15_000_000
export const ATTACH_LIMIT_FILES = 10

type IdeasState = { items: Idea[] | null; error: unknown | null }

/** Copies a reply as the assistant wrote it; the mark confirms it for a moment. */
function CopyReply({ text }: { text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  return <button type="button" aria-label={t(copied ? "exercises.assistant.copied" : "exercises.assistant.copy")}
    onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {}) }}
    className="-ml-1.5 flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:w-11">
    {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
  </button>
}

function Ideas({ state, onRetry, onPick }: { state: IdeasState; onRetry: () => void; onPick: (idea: Idea) => void }) {
  const t = useT()
  const [kind, setKind] = useState("all")
  const title = <h2 className="text-sm font-medium text-foreground">{t("exercises.assistant.ideas.title")}</h2>
  // The block has its title and its place from the start, so it is plain what is awaited and nothing jumps.
  if (state.error || state.items === null) return <div className="flex w-full flex-col gap-3">
    <div className="flex min-h-[var(--ib-control-h)] items-center">{title}</div>
    <div className="flex min-h-44 items-center justify-center">
      {state.error
        ? <LoadError compact message={t("exercises.assistant.ideas.loadError")} error={state.error} onRetry={onRetry} />
        : <IdeasLoading message={t("exercises.assistant.ideas.loading")} />}
    </div>
  </div>
  const kinds = [...new Set(state.items.map((idea) => idea.kind))]
  const shown = state.items.filter((idea) => kind === "all" || idea.kind === kind)
  return <div className="flex w-full flex-col gap-3">
    <div className="flex min-h-[var(--ib-control-h)] flex-wrap items-center justify-between gap-2">
      {title}
      {kinds.length > 1 && <Segmented value={kind} onChange={setKind} ariaLabel={t("exercises.assistant.ideas.kind")}
        options={[{ value: "all", label: t("exercises.assistant.ideas.all") }, ...kinds.map((value) => ({ value, label: categoryName(value) }))]} />}
    </div>
    {shown.length === 0 ? <EmptyState kind="task" compact message={t("exercises.assistant.ideas.empty")} /> : <ul className="grid gap-2 sm:grid-cols-2">
      {shown.map((idea) => <li key={idea.id} className="min-w-0">
        <button type="button" onClick={() => onPick(idea)}
          className="flex h-full w-full flex-col gap-1 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-foreground">{idea.title}</span><span className="shrink-0 text-xs text-muted-foreground">{categoryName(idea.kind)}</span></span>
          <span className="text-sm text-muted-foreground">{idea.text}</span>
        </button>
      </li>)}
    </ul>}
  </div>
}

export function ChatPane({ messages, failure = null, attachments, attaching, ideas, onRetryIdeas, busy, canSend, closed, specReady = false, opening = false, silent = false, onSend, onStop, onAttach, onDetach, className }: {
  messages: ChatMessage[]
  attachments: Attachment[]
  /** A file is being uploaded. */
  attaching: boolean
  /** What went wrong with the last message, in the words of the service. */
  failure?: string | null
  ideas: IdeasState
  onRetryIdeas: () => void
  /** The assistant is replying. */
  busy: boolean
  canSend: boolean
  /** The description of the module is complete and stands beside the conversation. */
  specReady?: boolean
  /** The sources of an existing module are being handed over. */
  opening?: boolean
  /** There is nothing to talk about: the module could not be opened, so no field is shown. */
  silent?: boolean
  closed: boolean
  onSend: (text: string) => void
  onStop: () => void
  onAttach: (file: File) => void
  onDetach: (attachmentId: string) => void
  className?: string
}) {
  const t = useT()
  const [draft, setDraft] = useState("")
  const [fileError, setFileError] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  // The list follows new text only while the reader is at the bottom: scrolling up to reread is not undone.
  const pinned = useRef(true)

  useLayoutEffect(() => {
    const node = scroller.current
    if (node && pinned.current) node.scrollTop = node.scrollHeight
  }, [messages])

  useEffect(() => {
    const node = field.current
    if (!node) return
    node.style.height = "auto"
    node.style.height = `${Math.min(node.scrollHeight, 320)}px`
  }, [draft])

  const text = draft.trim()
  const tooLong = draft.length > MESSAGE_LIMIT
  const ready = canSend && text.length > 0 && !tooLong

  function send() {
    if (!ready) return
    pinned.current = true
    onSend(text)
    setDraft("")
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    send()
  }

  function pick(files: FileList | null) {
    setFileError(null)
    for (const [index, file] of Array.from(files ?? []).entries()) {
      if (attachments.length + index >= ATTACH_LIMIT_FILES) { setFileError(t("exercises.assistant.attach.tooMany", { limit: ATTACH_LIMIT_FILES })); break }
      if (file.size > ATTACH_LIMIT_BYTES) { setFileError(t("exercises.assistant.attach.tooBig", { name: file.name, mb: ATTACH_LIMIT_BYTES / 1_000_000 })); continue }
      onAttach(file)
    }
    if (picker.current) picker.current.value = ""
  }

  const last = messages[messages.length - 1]
  const waiting = busy && last?.role === "user"

  const empty = messages.length === 0
  // Nothing is said yet: what this is for and ideas to begin with fill the place of the conversation.
  const start = empty && !failure && !opening

  return <section aria-label={t("exercises.assistant.chat")} className={cn("flex min-h-0 min-w-0 flex-col", className)}>
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto"
      onScroll={(event) => { const node = event.currentTarget; pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48 }}>
      {start
        ? <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-6 py-4">
          <div className="flex flex-col items-center gap-2 text-center">
            <EmptyPicture kind="brain" />
            <h2 className="mt-2 text-xl font-semibold text-foreground">{t("exercises.assistant.placeholder.first")}</h2>
            <p className="max-w-xl text-balance text-sm text-muted-foreground">{t("exercises.assistant.lead")}</p>
          </div>
          <Ideas state={ideas} onRetry={onRetryIdeas} onPick={(idea) => { setDraft(idea.text); field.current?.focus() }} />
        </div>
        : empty && failure
          ? <div className="flex min-h-full items-center justify-center py-6"><FailureNote text={failure} /></div>
          : empty
          ? <LoadingArea className="min-h-full" message={t("exercises.assistant.seed.loading")} />
          : <ol className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-2" aria-live="polite">
            {messages.map((message) => <li key={message.id} className={cn("flex min-w-0", message.role === "user" && "justify-end")}>
              {message.role === "user"
                ? <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg border border-border bg-card px-3 py-2 text-sm leading-6 text-foreground">{message.text}</div>
                : <div className="flex max-w-[92%] min-w-0 flex-col items-start gap-1">
                  <Markdown text={message.code === "edit_loaded" ? t("exercises.assistant.seed.loaded") : message.text} />
                  {!message.writing && message.text !== "" && <CopyReply text={message.text} />}
                </div>}
            </li>)}
            {waiting && <li className="flex items-center gap-2"><Spinner size="sm" label={t("exercises.assistant.replying")} /><span aria-hidden="true" className="text-sm text-muted-foreground">{t("exercises.assistant.replying")}</span></li>}
            {specReady && last?.role === "user" && !failure && <li className="text-sm leading-6 text-foreground">{t(messages.some((message) => message.code === "edit_loaded") ? "exercises.assistant.edit.specReady" : "exercises.assistant.specReady")}</li>}
            {failure && <li><FailureNote text={failure} /></li>}
          </ol>}
      </div>
    {!silent && <div className="mx-auto w-full max-w-3xl shrink-0 pt-3">
      <form method="post" onSubmit={(event) => { event.preventDefault(); send() }} aria-invalid={tooLong || undefined}
        className="rounded-xl border border-border bg-card transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 aria-[invalid=true]:border-destructive">
        {attachments.length > 0 && <ul aria-label={t("exercises.assistant.attach.list")} className="flex flex-wrap gap-1.5 px-2 pt-2">
          {attachments.map((file) => <li key={file.id} className="flex max-w-full items-center gap-1 rounded-md border border-border py-0.5 pl-2 pr-0.5 text-xs text-foreground">
            <span className="truncate" data-overflow-tip={file.name}>{file.name}</span>
            <button type="button" disabled={closed} onClick={() => onDetach(file.id)} aria-label={t("exercises.assistant.attach.remove", { name: file.name })}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:h-9 pointer-coarse:w-9">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </li>)}
        </ul>}
        {attaching && <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">{t("exercises.assistant.attach.busy")}</p>}
        <div className="flex items-end gap-1 p-1.5">
          <input ref={picker} type="file" multiple hidden tabIndex={-1} onChange={(event) => pick(event.target.files)} />
          <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={closed} busy={attaching} busyLabel={t("exercises.assistant.attaching")} onClick={() => picker.current?.click()}
            aria-label={t("exercises.assistant.attach")} aria-describedby={fileError ? "assistant-file-error" : undefined}>
            <Paperclip className="h-4 w-4" aria-hidden="true" />
          </Button>
          <textarea ref={field} rows={1} value={draft} disabled={closed} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown}
            aria-label={t("exercises.assistant.field")} aria-invalid={tooLong || undefined} aria-describedby={tooLong ? "assistant-field-error" : undefined}
            placeholder={t(start ? "exercises.assistant.placeholder.example" : "exercises.assistant.placeholder.next")}
            className="block min-h-8 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-1 py-1 text-sm leading-6 text-foreground placeholder:text-placeholder focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:py-2.5 pointer-coarse:text-base" />
          {/* There is something to press only while a reply can be stopped or a message can be sent. */}
          {busy
            ? <Button type="button" size="icon" className="shrink-0" onClick={onStop} aria-label={t("exercises.assistant.stopReply")}><Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /></Button>
            : text.length > 0 && <Button type="submit" size="icon" className="shrink-0" disabled={!ready} aria-label={t("exercises.assistant.send")}><ArrowUp className="h-4 w-4" aria-hidden="true" /></Button>}
        </div>
      </form>
      {tooLong && <p id="assistant-field-error" className="mt-1 text-xs text-destructive">{t("exercises.assistant.tooLong", { limit: MESSAGE_LIMIT })}</p>}
      {fileError && <p id="assistant-file-error" role="alert" className="mt-1 text-xs text-destructive">{fileError}</p>}
      <p className="mt-2 text-center text-xs text-muted-foreground">{t("exercises.assistant.notice")}</p>
    </div>}
  </section>
}
