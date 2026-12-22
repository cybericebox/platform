import {redirect} from "next/navigation";

// “Stands” moved into «Команди»; an old link keeps working.
export default function AnalyticsOldPage() {
    redirect("/manage/analytics/teams");
}
