"use client";

import Link from "next/link";
import {useState, type ReactNode} from "react";
import {ArrowLeft} from "lucide-react";
import {useT} from "@/i18n/useT";
import {PageAction, PageTabs} from "../PageLine";
import "./templateFrame.css";

// The page of one template: a line of 48px (the way back, the language of the text, the state and the actions) over two
// columns that scroll on their own, the editor and the preview. On a phone the columns are two tabs.
export function TemplateFrame({back, backLabel, languages, actions, editor, preview}: {
    back: string; backLabel: string; languages?: ReactNode; actions: ReactNode; editor: ReactNode; preview?: ReactNode;
}) {
    const t = useT()
    const [pane, setPane] = useState<"text" | "preview">("text");
    return <div className="event-template-editor event-page-full">
        <PageTabs><div className="event-template-editor__line">
            <Link className="event-template-editor__back" href={back}><ArrowLeft size={16} aria-hidden="true"/> {backLabel}</Link>
            {languages}
        </div></PageTabs>
        <PageAction><div className="event-template-editor__actions">{actions}</div></PageAction>
        {preview && <div className="ib-seg ib-seg--sm event-template-editor__panes" role="group" aria-label={t("manage.templates.panes")}>
            {(["text", "preview"] as const).map(value => <button key={value} type="button" aria-pressed={pane === value} onClick={() => setPane(value)}>{t(`manage.templates.pane.${value}`)}</button>)}
        </div>}
        <div className={`event-template-editor__columns${preview ? "" : " is-single"} is-${pane}`}>
            <div className="event-template-editor__fields">{editor}</div>
            {preview && <div className="event-template-editor__preview">{preview}</div>}
        </div>
    </div>;
}
