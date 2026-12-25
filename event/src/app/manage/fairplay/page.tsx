import {FairPlayPage} from "@/components/event/manage/fairplay/FairPlayPage";
import {journalFiltersFromParams} from "@/components/event/manage/journalViews";

// /manage/fairplay?tab=signals&teamId=…&challengeId=… opens the signals narrowed to a team and a task.
export default async function Page({searchParams}: {searchParams: Promise<{tab?: string; teamId?: string; challengeId?: string}>}) {
    const {tab, teamId, challengeId} = await searchParams;
    const filters = journalFiltersFromParams({teamId, challengeId});
    return <FairPlayPage initialTab={tab} signalFilters={{teamId: filters.teamID ?? undefined, challengeId: filters.challengeID ?? undefined}} />;
}
