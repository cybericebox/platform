"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {deliveryErrorLine, type MailJournalItem} from "@/api/manageMail";
import "./journal.css";

// The recipient user of a message: the name line, then the email muted. Without
// a name only the email; without both a dash.
export function MailRecipient({name, email}: {name: string; email: string}) {
    if (!name && !email) return <span className="event-manage-table__dim">—</span>;
    if (!name) return <>{email}</>;
    return <span className="event-manage-table__person"><strong>{name}</strong>{email && <small>{email}</small>}</span>;
}

const nilUUID = "00000000-0000-0000-0000-000000000000";

// The one recipient row of the details: «Name (email)», email alone without a
// name, a dash without both. Links to the participant when the user id is real.
export function DetailRecipient({item}: {item: MailJournalItem}) {
    const t = useT()
    const name = item.RecipientName.trim();
    const email = item.RecipientEmail.trim();
    if (!name && !email) return <span className="event-manage-table__dim">—</span>;
    const text = name && email ? t("manage.mail.journal.detail.recipientFull", {name, email}) : name || email;
    const id = item.RecipientUserID?.trim() ?? "";
    if (!id || id === nilUUID) return <>{text}</>;
    return <Link className="ib-link" href={`/manage/participants?person=${encodeURIComponent(id)}`}>{text}</Link>;
}

// A send failure or a reason for not sending: the text of a known platform reason or SMTP error kind with the raw
// server text under “Technical details”; anything else is the raw text itself.
export function MailErrorText({reason = "", kind, code, raw, wrapKey, className}: {reason?: string; kind: string; code: string; raw: string; wrapKey?: string; className?: string}) {
    const t = useT()
    const line = deliveryErrorLine(reason, kind, code, raw);
    return <div className={className}>
        <span>{wrapKey ? t(wrapKey, {error: line.text, reason: line.text}) : line.text}</span>
        {line.technical && <details className="event-mail-technical"><summary>{t("manage.mail.journal.technical")}</summary><code>{line.technical}</code></details>}
    </div>;
}
