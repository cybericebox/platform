"use client";

import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {blockingHref, type BoardBlocking} from "@/api/participantChallenges";
import {getPendingEventForms} from "@/api/participantEventForms";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {EVENT_FORMS_ENABLED} from "@/utils/features";
import {t} from "@/i18n/t";
import {richMessage} from "./richMessage";

// What is missing, by what it is: a form is filled in («Спершу заповніть»), a page is confirmed («Спершу підтвердьте»);
// a form already sent waits for the organiser's check («Відповідь на перевірці»).
function Line({item, className, keyName}: {item: BoardBlocking; className: string; keyName: string}) {
    return <p className={className}>{richMessage(t(keyName), {name: <Link className="ib-link" href={blockingHref(item)}>{item.Title}</Link>})}</p>;
}

function FormLine({item, className, eventID}: {item: BoardBlocking; className: string; eventID: string}) {
    const pending = useQuery({queryKey: ["event-pending-forms", eventID], queryFn: () => getPendingEventForms(eventID), enabled: EVENT_FORMS_ENABLED && !!eventID, retry: false, staleTime: 30_000, refetchOnWindowFocus: false});
    const checking = pending.data?.find(entry => entry.Form.ID === item.ID)?.State === "submitted";
    return <Line item={item} className={className} keyName={checking ? "challenges.blockedChecking" : "challenges.blockedForm"} />;
}

// One line for every page or form that has to be confirmed or filled in first, each with the way to it.
export function BlockedLines({items, className = "event-blocked"}: {items: BoardBlocking[]; className?: string}) {
    const eventID = useParticipantContext()?.event.EventID ?? "";
    return <>{items.map(item => {
        const key = `${item.Kind}:${item.ID || item.Slug || item.Title}`;
        return item.Kind === "form" ? <FormLine key={key} item={item} className={className} eventID={eventID} /> : <Line key={key} item={item} className={className} keyName="challenges.blocked" />;
    })}</>;
}

// The tasks as a whole wait for it: the lines stand alone, centred.
export function BlockedPage({items}: {items: BoardBlocking[]}) {
    return <div className="event-waiting"><BlockedLines items={items} className="event-waiting__line event-waiting__line--small" /></div>;
}
