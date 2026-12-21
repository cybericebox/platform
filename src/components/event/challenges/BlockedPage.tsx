"use client";

import Link from "next/link";
import {blockingHref, type BoardBlocking} from "@/api/participantChallenges";
import {t} from "@/i18n/t";
import {richMessage} from "./richMessage";

// What stands between the team and the tasks: one line, centred, with the way to it.
export function BlockedPage({blocking}: {blocking: BoardBlocking}) {
    return <div className="event-waiting"><p className="event-waiting__line event-waiting__line--small">{richMessage(t("challenges.blocked"), {name: <Link className="ib-link" href={blockingHref(blocking)}>{blocking.Title}</Link>})}</p></div>;
}
