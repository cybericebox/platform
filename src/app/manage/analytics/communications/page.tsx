import {redirect} from "next/navigation";

// “Communications” moved; an old link keeps working.
export default function AnalyticsOldPage() {
    redirect("/manage/mail-journal");
}
