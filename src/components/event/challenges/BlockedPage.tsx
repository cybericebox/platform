"use client";

import Link from "next/link";
import {blockingHref, type BoardBlocking} from "@/api/participantChallenges";
import {t} from "@/i18n/t";
import {richMessage} from "./richMessage";

// One line for every page or form that has to be confirmed first, each with the way to it.
export function BlockedLines({items, className = "event-blocked"}: {items: BoardBlocking[]; className?: string}) {
    return <>{items.map(item => <p key={`${item.Kind}:${item.ID || item.Slug || item.Title}`} className={className}>{richMessage(t("challenges.blocked"), {name: <Link className="ib-link" href={blockingHref(item)}>{item.Title}</Link>})}</p>)}</>;
}

// The tasks as a whole wait for it: the lines stand alone, centred.
export function BlockedPage({items}: {items: BoardBlocking[]}) {
    return <div className="event-waiting"><BlockedLines items={items} className="event-waiting__line event-waiting__line--small" /></div>;
}
