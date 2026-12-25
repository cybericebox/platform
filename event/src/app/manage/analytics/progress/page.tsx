import {redirect} from "next/navigation";

// “Progress” moved into «Хід заходу»; an old link keeps working.
export default function AnalyticsProgressPage() {
    redirect("/manage/analytics");
}
