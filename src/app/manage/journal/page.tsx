import {EventJournalPage} from "@/components/event/manage/journal/EventJournalPage";
import type {JournalPageParams} from "@/components/event/manage/journal/journalParams";

export default async function Page({searchParams}: {searchParams: Promise<JournalPageParams>}) {
    return <EventJournalPage params={await searchParams} />;
}
