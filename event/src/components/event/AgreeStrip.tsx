"use client";

import Link from "next/link";
import {Check} from "lucide-react";
import {useT} from "@/i18n/useT";
import {EventButton} from "@/components/ui/EventButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {formatDateTime} from "@/utils/dateTime";

// Where one goes after agreeing: the next page to agree with, else the tasks.
export type AfterAgreement = {href: string; label: string} | null;

// The agreement at the foot of a page: the button, or, once pressed, the same place grey with a check mark and, in the
// tooltip, when, followed by the way on. The organiser chooses the words and the side.
export function AgreeStrip({align, label, agreedLabel, agreedAt, busy = false, onAgree, next = null}: {
    align?: string | null; label?: string | null; agreedLabel?: string | null; agreedAt?: string | null; busy?: boolean; onAgree: () => void; next?: AfterAgreement;
}) {
    const t = useT();
    return <div className={`event-confirm is-${align || "left"}`}>{agreedAt ? <>
        <EventTooltip content={t("challenges.agreedAt", {time: formatDateTime(agreedAt)})}>{id =>
            <button type="button" className="ib-btn event-confirm__agreed" aria-disabled="true" aria-describedby={id}><Check size={16} aria-hidden="true" />{agreedLabel || t("challenges.agreed")}</button>}
        </EventTooltip>
        {next && <Link className="ib-btn ib-btn--primary event-named-btn" href={next.href}><span>{next.label}</span></Link>}
    </> : <EventButton className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")} onClick={onAgree}>{label || t("challenges.confirm")}</EventButton>}</div>;
}
