import {EventBanner} from "@/components/event/EventBanner";
import {t} from "@/i18n/t";

// The one neutral line the platform gives a suspended or excluded team (the server words it).
export function TeamNotice({notice}: {notice?: string | null}) {
    if (!notice) return null;
    return <EventBanner tone="warning" title={t("fairplay.notice.title")} message={notice} />;
}
