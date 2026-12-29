"use client";

import {PageName} from "@/components/event/manage/PageLine";
import { useT } from "@/i18n/useT"
import {MailSettingsPanel} from "./MailSettingsPanel";

export function MailSection() {
    const t = useT()
    return <div className="event-manage-settings event-manage-mail">
        <PageName>{t("ui.notif.menu.settings")}</PageName>
        <MailSettingsPanel />
    </div>;
}
