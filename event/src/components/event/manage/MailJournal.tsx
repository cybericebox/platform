"use client";

import {useMemo} from "react";
import Link from "next/link";
import {useT} from "@/i18n/useT";
import {
    deliveryErrorLine, getEventMailJournal, getEventMailJournalFacets, mailBroadcastType, mailJournalTypeLabel, mailJournalTypes, mailTestType, mailTransportLabel,
    resendEventMail, type MailJournalItem,
} from "@/api/manageMail";
import {signalLabel, signalLabels} from "@/api/manageNotifications";
import {DispatchJournal, type JournalSource} from "@ui/notifications/journal/DispatchJournal";
import {DetailRecipient, MailRecipient} from "./MailJournalParts";
import {useHasKey} from "./managerContext";
import {useManager} from "./ManagerShell";
import "./journal.css";

const RESEND_LIMIT = 50;
const typeTitle = (type: string) => mailJournalTypeLabel(type, value => signalLabel(value).title);

// The one address shown in a row: where the letter went, else the person's own.
function Recipient({item}: {item: MailJournalItem}) {
    const target = item.Targets.find(entry => entry.Channel === "email") ?? item.Targets[0];
    const name = target?.RecipientName || item.RecipientName;
    // The address has a column of its own.
    return <div className="min-w-0 truncate [&_*]:block [&_*]:truncate">{name ? <MailRecipient name={name} email="" /> : "—"}</div>;
}

// “Sending log” of an event: the shared journal of the platform (platform/ui) with this event's records.
export function MailJournal() {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    // Who may not see the addresses cannot search by them; who may not send to participants cannot send again.
    const has = useHasKey();
    const seesPeople = has("event.personal-data.read"), canSend = has("event.comms.update");
    const types = useMemo(() => mailJournalTypes(Object.keys(signalLabels())), [t]); // eslint-disable-line react-hooks/exhaustive-deps

    const source: JournalSource<MailJournalItem> = {
        table: "event.mail-journal", scope: eventID, frame: "event-manage-settings event-table-bleed",
        list: params => getEventMailJournal(eventID, params),
        facets: params => getEventMailJournalFacets(eventID, params),
        types, typeLabel: typeTitle, isTest: type => type === mailTestType,
        transports: ["event", "platform"], transportLabel: mailTransportLabel,
        channelLabel: channel => t(channel === "email" ? "manage.mail.channel.email" : "manage.mail.channel.inApp"),
        errorView: (reason, kind, code, raw) => raw || reason ? deliveryErrorLine(reason ?? "", kind ?? "", code ?? "", raw ?? "") : null,
        recipient: item => <Recipient item={item} />,
        detailRecipient: item => <DetailRecipient item={item} />,
        detailMore: item => item.NotificationType === mailBroadcastType && item.BroadcastID ? <Link className="ib-link" href={`/manage/notifications/broadcasts/${item.BroadcastID}`}>{t("manage.mail.journal.openBroadcast")}</Link> : null,
        searchLabel: seesPeople ? t("manage.mail.journal.search") : undefined,
        empty: t("manage.mail.journal.empty"),
        selectable: item => item.Resendable,
        resend: canSend ? ids => resendEventMail(eventID, ids) : undefined,
        resendLimit: RESEND_LIMIT,
    };

    return <DispatchJournal source={source} />;
}
