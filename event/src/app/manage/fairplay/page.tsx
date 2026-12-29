import {FairPlayPage} from "@/components/event/manage/fairplay/FairPlayPage";
import {journalFiltersFromParams} from "@/components/event/manage/journalViews";

// /manage/fairplay?teamId=… narrows the list to one team (the attempts journal's warning icon links there); ?case=… opens that case beside the list («Головна» leads to it).
export default async function ViolationsRoute({searchParams}: {searchParams: Promise<{tab?: string; teamId?: string; case?: string}>}) {
    const {tab, teamId, case: caseID} = await searchParams;
    const filters = journalFiltersFromParams({teamId});
    return <FairPlayPage tab={tab === "done" || tab === "decisions" ? "done" : "new"} initialFilters={{teamId: filters.teamID ?? undefined, caseID: /^[0-9a-f-]{36}$/i.test(caseID ?? "") ? caseID : undefined}} />;
}
