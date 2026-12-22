import {redirect} from "next/navigation";

// “Report” moved; an old link keeps working.
export default function AnalyticsOldPage() {
    redirect("/manage/analytics/summary");
}
