"use client";

import { useT } from "@/i18n/useT"
import {MailSettingsPanel} from "./MailSettingsPanel";

export function MailSection() {
    const t = useT()
    return <div className="event-manage-settings event-manage-mail">
        <header className="event-manage-heading"><div><h1>{t("manage.nav.mail")}</h1><p>{t("manage.mail.subtitle")}</p></div></header>
        <MailSettingsPanel />
    </div>;
}
