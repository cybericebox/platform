"use client"

import { useLang, useT } from "@/i18n/useT"
import { useState } from "react"
import Link from "next/link"
import { Check, Copy } from "lucide-react"

import { Button } from "@/components/ui/button"
import { errorCode } from "@/components/ui/load-error"
import { LoadErrorPicture, NoAccessPicture, NotFoundPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { t } from "@/i18n/t"
import { feedbackHref } from "@/lib/feedback"
import { isServerError, reference, reportHref } from "@/lib/errorReport"

const HOME = "/dashboard"

// Browser history back; a tab opened straight on the failing page goes home instead.
export function goBack() {
  if (window.history.length > 1) window.history.back()
  // a full load leaves the failed render state behind
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  else window.location.assign(HOME)
}

/**
 * The one error / not-found layout (DS patterns/error-page): the state picture of the status, title, one
 * line, actions and, for an error that carries a platform code, the faint "Error code" line.
 * It always sits inside a site frame (the bar stays). `page` = the failure is the whole page (global error, failed
 * session check): its title is the h1. `block` = only a part of the page failed. `onRetry` makes "Reload" the primary action, otherwise "Go home";
 * "Back" is always the quiet second one. `title` may be two lines.
 */
export function ErrorPage({ mode, status, title, text, onRetry, error, report = false }: {
  mode: "page" | "block"
  /** The HTTP status: it picks the picture. */
  status: number
  title: string | readonly [string, string]
  text: string
  onRetry?: () => void
  /** The failure, for its platform error code (the numeric Status.Code or the HTTP status). */
  error?: unknown
  /**
   * A 500 page. A backend 5xx says it is already journaled and shows the reference number
   * («{code}-{rid8}», copyable); a frontend crash says nothing was journaled. Both get
   * "Report details", the prefilled feedback mail. A 404 leaves this off.
   */
  report?: boolean
}) {
  const t = useT()
  const ref = report ? reference(error) : undefined
  const code = ref ? undefined : errorCode(error)
  const body = report && isServerError(error) ? t("error.page.serverBody") : text
  const Heading = mode === "page" ? "h1" : "h2"
  const column = (
    <>
      {status === 404 ? <NotFoundPicture /> : status === 403 ? <NoAccessPicture /> : <LoadErrorPicture />}
      <PageOutline kind={status === 403 ? "shield" : "network"} />
      <Heading className="ib-error__title">
        {typeof title === "string" ? title : title.map((line) => <span key={line} className="ib-error__line">{line}</span>)}
      </Heading>
      <p className="ib-error__text">{body}</p>
      <div className="ib-error__actions">
        {onRetry
          ? <Button onClick={onRetry}>{t("error.page.retry")}</Button>
          : <Button asChild><Link href={HOME}>{t("error.goHome")}</Link></Button>}
        <Button variant="link" onClick={goBack}>{t("error.page.back")}</Button>
      </div>
      {ref && <Reference value={ref} />}
      {code !== undefined && <p className="ib-error__ref">{t("error.load.code", { code })}</p>}
      {report && <ReportLink error={error} />}
    </>
  )
  return <div role="alert" className="ib-error ib-error--block ib-error--fill"><div className="ib-error__main">{column}</div></div>
}

/** The route-level 404 inside the shell, or an in-page «not found» block with its own context title. */
export function NotFoundBlock({ title = t("error.notFound"), body = t("error.notFoundDescription") }: { title?: string; body?: string }) {
  useLang()
  return <ErrorPage mode="block" status={404} title={title} text={body} />
}

/** "Reference number: …" with a small copy button; the result is announced through a live region. */
function Reference({ value }: { value: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    })
  }
  return (
    <p className="ib-error__ref">
      {t("error.report.ref")}: {value}
      <button type="button" className="ib-error__copy" aria-label={t("error.report.copy")} onClick={copy}>
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      </button>
      <span role="status" className="sr-only">{copied ? t("error.report.copied") : ""}</span>
    </p>
  )
}

/** The feedback mail prefilled with the page, time and the reference (or the crash message); built at click time, the URL and clock are the browser's. */
function ReportLink({ error }: { error: unknown }) {
  const t = useT()
  const fill = (event: { currentTarget: HTMLAnchorElement }) => { event.currentTarget.href = reportHref(error) }
  const ref = reference(error)
  return <Button asChild variant="link"><a href={feedbackHref(ref ? t("error.report.subjectRef", { ref }) : t("error.report.subject"))} onClick={fill} onAuxClick={fill}>{t("error.report.link")}</a></Button>
}
