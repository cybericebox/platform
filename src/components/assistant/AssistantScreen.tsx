"use client"

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { createHttpSource } from "@/api/assistant/httpSource"
import { createMockSource, type DemoScenario } from "@/api/assistant/mockSource"
import type { AssistantEvent, AssistantSource, Idea, SessionSeed } from "@/api/assistant/types"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { ApiError } from "@/api/client"
import { Segmented } from "@/components/ui/segmented"
import { toastApiError } from "@/components/ui/toastApiError"
import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import { PageHeader } from "@/components/ui/page-header"
import { Badge } from "@/components/ui/badge"
import { LoadingArea } from "@/components/ui/spinner"
import { NoAccessScreen } from "@/components/shell/NoAccessScreen"
import { useBrainUse } from "@/lib/useBrainUse"
import { applyEvent, assistantBusy, canSend, EMPTY_SESSION, type SessionState } from "@/lib/assistant/session"
import { downloadBlob } from "@/lib/downloadBlob"
import { cn } from "@/utils/cn"
import { ChatPane } from "./ChatPane"
import { WorkPane } from "./WorkPane"

const SCENARIOS: DemoScenario[] = ["static", "auto", "live", "fail", "trivial"]

/** How long to wait before reading a lost stream again; the wait grows with every failure in a row. */
const RETRY_MS = [1000, 2000, 5000, 10_000]

type Pending = "start" | "stop" | "download" | "save" | "attach" | "close" | "open"

function reduce(state: SessionState, event: AssistantEvent): SessionState {
  return applyEvent(state, event)
}

function expiryTime(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" })
}

export function AssistantScreen() {
  const t = useT()
  const use = useBrainUse()
  const params = useSearchParams()
  const sessionId = params.get("session")
  const from = params.get("from")
  const version = params.get("version")
  const demo = params.get("demo")
  // `?demo=` plays a scripted session in the browser, for looking at the screen without the service.
  const scenario = SCENARIOS.includes(demo as DemoScenario) ? demo as DemoScenario : null
  const source: AssistantSource = useMemo(() => scenario ? createMockSource(scenario) : createHttpSource(), [scenario])
  const seed: SessionSeed | null = useMemo(() => from ? { exerciseId: from, versionId: version || null } : null, [from, version])
  if (use === null) return <LoadingArea className="h-full" label={t("admin.loading")} />
  if (!use) return <NoAccessScreen mode="block" title={t("exercises.assistant.noAccess")} />
  // Another session is another page state: remount instead of resetting every hook.
  return <Session key={`${scenario ?? ""}:${sessionId ?? ""}:${from ?? ""}`} source={source} sessionId={sessionId} scenario={scenario} seed={seed} />
}

function Session({ source, sessionId, scenario, seed }: { source: AssistantSource; sessionId: string | null; scenario: DemoScenario | null; seed: SessionSeed | null }) {
  const t = useT()
  const router = useRouter()
  const [state, dispatch] = useReducer(reduce, EMPTY_SESSION)
  const seq = useRef(0)
  useEffect(() => { seq.current = state.seq }, [state.seq])
  const [dropped, setDropped] = useState<unknown | null>(null)
  // Bumped to read the stream again after it was lost.
  const [attempt, setAttempt] = useState(0)
  const failures = useRef(0)

  useEffect(() => {
    if (!sessionId) return
    let live = true
    let timer = 0
    const stop = source.subscribe(sessionId, seq.current, (event) => {
      if (!live) return
      failures.current = 0
      setDropped(null)
      dispatch(event)
    }, (cause) => {
      if (!live) return
      setDropped(cause)
      const wait = RETRY_MS[Math.min(failures.current, RETRY_MS.length - 1)]
      if (cause instanceof ApiError && (cause.status === 404 || cause.status === 410)) return
      failures.current += 1
      timer = window.setTimeout(() => setAttempt((current) => current + 1), wait)
    })
    return () => { live = false; window.clearTimeout(timer); stop() }
  }, [sessionId, source, attempt])

  const [ideas, setIdeas] = useState<{ items: Idea[] | null; error: unknown | null }>({ items: null, error: null })
  const [ideasKey, setIdeasKey] = useState(0)
  useEffect(() => {
    let live = true
    source.ideas().then((items) => { if (live) setIdeas({ items, error: null }) }, (error) => { if (live) setIdeas({ items: [], error }) })
    return () => { live = false }
  }, [source, ideasKey])

  const [pending, setPending] = useState<Pending | null>(null)
  const [confirmNew, setConfirmNew] = useState(false)
  const [view, setView] = useState<"chat" | "work">("chat")

  const href = useCallback((session: string | null) => {
    const query = new URLSearchParams()
    if (session) query.set("session", session)
    if (scenario) query.set("demo", scenario)
    const text = query.toString()
    return `/assistant/${text ? `?${text}` : ""}`
  }, [scenario])

  /** The session to act on; the first action of a new conversation opens it. */
  async function ensureSession(): Promise<string> {
    if (sessionId) return sessionId
    const id = await source.open()
    router.replace(href(id))
    return id
  }

  async function send(text: string) {
    try {
      await source.send(await ensureSession(), text)
    } catch (error) {
      toastApiError(error, () => void send(text))
    }
  }

  async function run(kind: Pending, action: (id: string) => Promise<void>) {
    setPending(kind)
    try {
      await action(await ensureSession())
    } catch (error) {
      toastApiError(error, () => void run(kind, action))
    } finally {
      setPending(null)
    }
  }

  async function openSeeded(from: SessionSeed) {
    setPending("open")
    try {
      router.replace(href(await source.open(from)))
    } catch (error) {
      toastApiError(error, () => void openSeeded(from))
    } finally {
      setPending(null)
    }
  }

  async function startNew() {
    setPending("close")
    try {
      if (sessionId) await source.close(sessionId)
      setConfirmNew(false)
      setView("chat")
      router.replace(href(null))
    } catch (error) {
      toastApiError(error, () => void startNew())
    } finally {
      setPending(null)
    }
  }

  // The service no longer has the session: reading it again would never help.
  const gone = dropped instanceof ApiError && (dropped.status === 404 || dropped.status === 410)
  const closed = state.status === "closed"
  const busy = assistantBusy(state)
  const until = expiryTime(state.expiresAt)
  const hasWork = state.spec !== null
  // On a phone the two panes take turns; the work pane is offered once there is something in it.
  const showChat = view === "chat" || !hasWork
  // Continuing an existing task sends its sources to the assistant, so it starts on the author's word.
  const offerSeed = !sessionId && seed !== null

  // The panel fills the page at every width, so the message field stays in view and only the lists scroll.
  return <div className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
    <PageHeader title={t("exercises.assistant.title")} onTitleLine="always"
      badge={sessionId && <><Badge tone={state.status === "failed" ? "warn" : state.status === "done" ? "ok" : "neutral"}>{t(`exercises.assistant.status.${state.status}`)}</Badge>{until && !closed && <span className="text-sm text-muted-foreground">{t("exercises.assistant.until", { time: until })}</span>}</>}
      actions={(scenario || sessionId) && <>
        {scenario && <Segmented value={scenario} ariaLabel={t("exercises.assistant.demo")}
          onChange={(value) => router.replace(`/assistant/?demo=${value}`)}
          options={SCENARIOS.map((value) => ({ value, label: t(`exercises.assistant.demo.${value}`) }))} />}
        {sessionId && <Button variant="outline" onClick={() => closed || state.messages.length === 0 ? void startNew() : setConfirmNew(true)}>{t("exercises.assistant.new")}</Button>}
      </>} />
    {scenario && <p className="rounded-md bg-[var(--ib-warn-bg)] px-3 py-2 text-sm text-[var(--ib-warn)]">{t("exercises.assistant.demo.notice")}</p>}

    {gone
      ? <EmptyState className="flex-1" picture="doc" message={t("exercises.assistant.closed")} action={<Button onClick={() => router.replace(href(null))}>{t("exercises.assistant.new")}</Button>} />
      : offerSeed
        ? <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
          <h2 className="text-base font-semibold text-foreground">{t("exercises.assistant.seed.title")}</h2>
          <p className="max-w-md text-sm text-muted-foreground">{t("exercises.assistant.seed.text")}</p>
          <Button onClick={() => void openSeeded(seed)} busy={pending === "open"} busyLabel={t("exercises.assistant.seed.busy")}>{t("exercises.assistant.seed.start")}</Button>
        </div>
        : <>
          {hasWork && <Segmented className="self-start lg:hidden" value={showChat ? "chat" : "work"} onChange={(value) => setView(value as "chat" | "work")} ariaLabel={t("exercises.assistant.view")}
            options={[{ value: "chat", label: t("exercises.assistant.chat") }, { value: "work", label: t("exercises.assistant.work") }]} />}
          {dropped !== null && <p role="status" className="text-sm text-muted-foreground">{t("exercises.assistant.reconnecting")}</p>}
          {closed && <p role="status" className="text-sm text-muted-foreground">{t("exercises.assistant.closed")}</p>}
          <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(24rem,2fr)]">
            <ChatPane className={cn(!showChat && "hidden lg:flex")} messages={state.messages} failure={state.steps.some((step) => step.status === "failed") ? null : state.error} attachments={state.attachments} attaching={pending === "attach"}
              specReady={state.status === "ready" && state.spec !== null} ideas={ideas} onRetryIdeas={() => setIdeasKey((key) => key + 1)}
              opening={state.status === "loading"} busy={busy} canSend={!closed && canSend(state)} closed={closed}
              onSend={(text) => void send(text)} onStop={() => void run("stop", (id) => source.stop(id))}
              onAttach={(file) => void run("attach", (id) => source.attach(id, file))}
              onDetach={(attachmentId) => void run("attach", (id) => source.detach(id, attachmentId))} />
            <WorkPane className={cn(showChat && "hidden lg:flex")} state={state}
              starting={pending === "start"} stopping={pending === "stop"} downloading={pending === "download"} saving={pending === "save"}
              onStart={() => { setView("work"); void run("start", (id) => source.start(id)) }}
              onStop={() => void run("stop", (id) => source.stop(id))}
              onSave={() => void run("save", (id) => source.save(id))}
              onDownload={() => void run("download", async (id) => { const file = await source.download(id); downloadBlob(file.blob, file.filename) })} />
          </div>
        </>}

    <ConfirmDialog open={confirmNew} tone="danger" title={t("exercises.assistant.new.title")} description={t("exercises.assistant.new.text")}
      confirmLabel={t("exercises.assistant.new.confirm")} busyLabel={t("exercises.assistant.new.busy")} busy={pending === "close"}
      onCancel={() => setConfirmNew(false)} onConfirm={() => void startNew()} />
  </div>
}
