"use client";

import {Lock} from "lucide-react";
import type {CSSProperties} from "react";
import {useScaledWindow} from "./useScaledWindow";
import {useT} from "@/i18n/useT";
import crest from "@/styles/assets/crest-128.png";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {richTextHasContent, type ContentRichText} from "@/components/event/content/richTextState";
import {PlatformCredit} from "@/components/event/PlatformCredit";
import {TaskViewSample} from "./TaskViewSample";

// A browser window with the participant's page of the event, in the event's own colors: the site's classes and
// tokens, so each color stands where it works on the site. It shows what the site shows without a logo or an icon.
export function SitePreview({theme, style, title, logo, icon, footer}: {
    theme: "light" | "dark"; style?: CSSProperties; title: string; logo: string; icon: string; footer: ContentRichText;
}) {
    const t = useT()
    const host = typeof window === "undefined" ? "" : window.location.host;
    const {frame, box} = useScaledWindow();
    return <div className="event-site" ref={frame} style={style} data-theme={theme} role="img" aria-label={t("manage.settings.sample.caption")} inert>
        {/* Drawn once its size is known: unscaled for a moment, it would jump. */}
        <div className="event-site__window" style={box ?? {visibility: typeof ResizeObserver === "undefined" ? undefined : "hidden"}} data-tall={box && Number(box.height) >= 560 ? "" : undefined} data-phone={box && Number(box.width) <= 500 ? "" : undefined} data-tiny={box && Number(box.height) < 360 && Number(box.width) > 500 ? "" : undefined} data-low={box && Number(box.height) < 540 && Number(box.width) > 500 ? "" : undefined}>
        <div className="event-site__chrome">
            <div className="event-site__tabs">
                <i /><i /><i />
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob or the media proxy, shown as it is */}
                <span><img src={icon || "/platform-favicon.ico"} alt="" /><b>{title}</b></span>
            </div>
            <div className="event-site__address"><Lock aria-hidden="true" /><span>{`https://${host}/challenges`}</span></div>
        </div>
        <div className="event-site__page">
            {/* without a logo the site shows the platform mark */}
            <TaskViewSample title={title} logo={logo || crest.src} footer={<div className="event-site__footer ib-footer__signature">{richTextHasContent(footer) ? <EventRichTextView value={footer} /> : <PlatformCredit />}</div>} />
        </div>
        </div>
    </div>;
}
