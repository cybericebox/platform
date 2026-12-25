import {notFound, redirect} from "next/navigation";
import {showIntegrity} from "@/utils/origins";

// «Integrity» is the «Signals» tab of fair play now; an old link keeps working, with its team and task.
export default async function AnalyticsIntegrityPage({searchParams}: {searchParams: Promise<{teamId?: string; challengeId?: string}>}) {
    if (!showIntegrity) notFound();
    const {teamId, challengeId} = await searchParams;
    redirect(`/manage/fairplay?${new URLSearchParams({tab: "signals", ...(teamId ? {teamId} : {}), ...(challengeId ? {challengeId} : {})}).toString()}`);
}
