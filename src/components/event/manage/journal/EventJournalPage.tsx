"use client";

import {t} from "@/i18n/t";
import {EventJournal} from "./EventJournal";

export function EventJournalPage() {
    return <div className="event-manage-settings event-journal">
        <header className="event-manage-heading"><div><h1>{t("manage.eventJournal.title")}</h1></div></header>
        <EventJournal />
    </div>;
}
