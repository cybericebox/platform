"use client";

import {t} from "@/i18n/t";
import type {JournalFilters} from "@/api/manageJournal";
import {EventJournal} from "./EventJournal";

export type JournalPageParams = {objectType?: string; objectId?: string; actorId?: string; action?: string};

// The address may open the log already narrowed: ?objectType=participant|team|..., &objectId=<id>, &actorId=<id>,
// &action=<group such as team or an action such as team.hidden_changed>.
export const journalInitialFilters = (params: JournalPageParams): Partial<JournalFilters> => ({
    objectType: params.objectType || null, objectID: params.objectId || null, actorID: params.actorId || null, group: params.action || null,
});

export function EventJournalPage({params = {}}: {params?: JournalPageParams}) {
    return <div className="event-manage-settings event-journal">
        <header className="event-manage-heading"><div><h1>{t("manage.eventJournal.title")}</h1></div></header>
        <EventJournal initial={journalInitialFilters(params)} />
    </div>;
}
