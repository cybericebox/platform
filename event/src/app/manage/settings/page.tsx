"use client";

import {CancelChanges} from "@ui/page/CancelChanges";
import {useState} from "react";
import {Image as ImageIcon} from "lucide-react";
import {FormCard} from "@ui/page/FormPage";
import {PageMenu} from "@ui/page/PageMenu";
import {useT} from "@/i18n/useT";
import {useManager} from "@/components/event/manage/ManagerShell";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {Seg} from "@/components/event/manage/Seg";
import {useDescriptionCard} from "@/components/event/manage/general/useDescriptionCard";
import {useAppearanceCard} from "@/components/event/manage/general/useAppearanceCard";
import {SitePreview} from "@/components/event/manage/general/SitePreview";
import {EventButton} from "@/components/ui/EventButton";
import {EventLoading} from "@/components/event/EventLoading";
import "@/components/event/manage/splitPage.css";
import "@/components/event/manage/general/general.css";

// «Загальне»: what the event is called, how it looks, and both on an example. One «Зберегти» saves what changed.
export default function ManageGeneralPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const appearance = useAppearanceCard();
    const description = useDescriptionCard();
    const [theme, setTheme] = useState<"light" | "dark">("light");
    const {name, description: text, picture} = description.preview;
    const {style, logo, icon, footer} = appearance.preview;
    const dirty = description.dirty || appearance.dirty;
    const busy = description.busy || appearance.busy;
    const blocked = description.dirty && description.blocked || appearance.dirty && appearance.blocked;
    const title = name || event.Name;

    // One after the other: both write the settings of the event.
    async function save() {
        if (description.dirty) await description.save();
        if (appearance.dirty) await appearance.save();
    }

    return <div className="event-general">
        <PageName>{t("manage.settings.title")}</PageName>
        {canManage && <PageAction>
            {appearance.reset && <PageMenu label={t("manage.shell.pageActions")} items={[{key: "reset", label: t("manage.appearance.resetAll"), onSelect: appearance.reset}]} />}
            <CancelChanges dirty={dirty} disabled={busy} onCancel={() => {description.discard(); appearance.discard();}} />
            <EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="button" disabled={busy || blocked} onClick={() => void save()} busy={busy} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
        </PageAction>}
        {/* The page comes whole: cards that fill one by one would push each other and the example down. */}
        {description.loading || appearance.loading ? <EventLoading event={event} /> : <>
        {description.card}
        {appearance.card}
        <FormCard title={t("manage.settings.example")} actions={<Seg<"light" | "dark"> label={t("manage.settings.exampleTheme")} value={theme} onChange={setTheme} options={[{value: "light", label: t("manage.settings.exampleLight")}, {value: "dark", label: t("manage.settings.exampleDark")}]} />}>
            <div className="event-general__examples">
                <figure>
                    <figcaption>{t("manage.settings.linkPreview")}</figcaption>
                    <div className="event-general__link" data-theme={theme}>
                        <div className="event-general__picture">
                            {picture
                                // eslint-disable-next-line @next/next/no-img-element -- Local blob and event media proxy need immediate draft preview.
                                ? <img src={picture} alt="" />
                                : <span className="event-general__nopicture"><ImageIcon size={16} aria-hidden="true" /></span>}
                        </div>
                        <div><small>{typeof window === "undefined" ? "" : window.location.host}</small><b>{title}</b>{text && <p>{text}</p>}</div>
                    </div>
                </figure>
                <figure>
                    <figcaption>{t("manage.preview.participant")}</figcaption>
                    <SitePreview theme={theme} style={style} title={title} logo={logo} icon={icon} footer={footer} />
                </figure>
            </div>
        </FormCard>
        </>}
    </div>;
}
