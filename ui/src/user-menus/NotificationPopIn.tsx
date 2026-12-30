"use client"

/* eslint-disable @eslint-react/dom-no-dangerously-set-innerhtml -- Notification HTML is sanitized with DOMPurify at each insertion point. */

// Part of the shared user menus: the same bytes in every frontend (core.sha256.json). Change it in all five.

import { useEffect, useRef, useState } from "react"
import DOMPurify from "isomorphic-dompurify"
import { X } from "lucide-react"

import { messageText, popInDuration, safeHref, type InboxMessage } from "./inboxModel"
import { NotificationMessageCard, notificationAccent } from "./NotificationCard"
import { useHeaderText } from "@host/components/user-menus/site"
import "./user-menus.css"

export type PopInMessage = Pick<InboxMessage, "ID" | "Title" | "Body" | "TitleEn" | "BodyEn" | "Icon" | "Tone" | "AccentColor" | "AutoDismissMs" | "Actions">

// The pop-in body carries what the admin editor can write: bold, italic and line breaks. The inbox list shows plain text.
export function popInBodyHTML(body: string, keepBrand: (value: string) => string): string {
  return keepBrand(DOMPurify.sanitize(body, { ALLOWED_TAGS: ["strong", "b", "em", "i", "br"], ALLOWED_ATTR: [] }))
}

export function NotificationPopIn({ message, onClose, onAction, preview = false }: {
  message: PopInMessage
  onClose: () => void
  onAction: (href: string) => void
  /** An editor preview: the same card, without its delivery timer. */
  preview?: boolean
}) {
  const { t, keepBrand, locale } = useHeaderText()
  const text = messageText(message, locale)
  const action = message.Actions?.find((item) => item.label && safeHref(item.href ?? ""))
  // A pop-in with an action stays until it is used or closed: the reader needs time to decide.
  const duration = action ? 0 : popInDuration(message.AutoDismissMs)
  const [paused, setPaused] = useState(false)
  const remainingRef = useRef(duration)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => { remainingRef.current = duration }, [duration, message.ID])
  useEffect(() => {
    if (preview || duration <= 0 || paused) return
    const started = Date.now()
    const timer = window.setTimeout(() => closeRef.current(), remainingRef.current)
    return () => {
      window.clearTimeout(timer)
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - started))
    }
  }, [duration, paused, preview, message.ID])

  return <div role="group" aria-label={t("inbox.new")} className="ib-head ib-head-popin" onTouchStart={() => setPaused(true)} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false) }}>
    <button type="button" onClick={onClose} aria-label={t("inbox.dismiss")} className="ib-head-x ib-head-popin__close"><X size={16} aria-hidden="true" /></button>
    <div className="ib-head-popin__content">
      <NotificationMessageCard
        icon={message.Icon} tone={message.Tone} accentColor={message.AccentColor} title={text.title}
        body={text.body && <div dangerouslySetInnerHTML={{ __html: popInBodyHTML(text.body, keepBrand) }} />}
        actions={action && <button type="button" onClick={() => onAction(action.href)} className="ib-head-link ib-head-link--lg">{action.label}</button>}
      />
    </div>
    {duration > 0 && <span aria-hidden="true" className="ib-head-popin__track">
      <span style={{ backgroundColor: notificationAccent(message.Tone, message.AccentColor), animationDuration: `${duration}ms`, animationPlayState: paused ? "paused" : "running" }} />
    </span>}
  </div>
}
