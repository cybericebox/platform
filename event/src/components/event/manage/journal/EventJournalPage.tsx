"use client";

import {EventJournal} from "./EventJournal";
import {journalInitialFilters, type JournalPageParams} from "./journalParams";

export function EventJournalPage({params = {}}: {params?: JournalPageParams}) {
    return <EventJournal initial={journalInitialFilters(params)} />;
}
