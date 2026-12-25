import { useT } from "@/i18n/useT"
import {EventBanner} from "@/components/event/EventBanner";

// The one neutral line the platform gives a suspended or excluded team (the server words it).
export function TeamNotice({notice}: {notice?: string | null}) {
    const t = useT()
    if (!notice) return null;
    return <EventBanner tone="warning" title={t("fairplay.notice.title")} message={notice} />;
}
