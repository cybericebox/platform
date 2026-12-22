"use client";

import {t} from "@/i18n/t";
import {EventJournal} from "./EventJournal";
import {journalInitialFilters, type JournalPageParams} from "./journalParams";

export function EventJournalPage({params = {}}: {params?: JournalPageParams}) {
    return <div className="event-manage-settings event-journal">
        <header className="event-manage-heading"><div><h1>{t("manage.eventJournal.title")}</h1></div></header>
        <EventJournal initial={journalInitialFilters(params)} />
    </div>;
}
