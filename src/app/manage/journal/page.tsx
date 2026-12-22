import {EventJournalPage, type JournalPageParams} from "@/components/event/manage/journal/EventJournalPage";

export default async function Page({searchParams}: {searchParams: Promise<JournalPageParams>}) {
    return <EventJournalPage params={await searchParams} />;
}
