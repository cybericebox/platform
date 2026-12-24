"use client";

import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState} from "react";
import {useDraftRouter as useRouter} from "@/components/event/manage/manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {failureText, toastFailure} from "@/components/ui/toastApiError";
import {
    channelSignals, customizeManageInAppTemplate, getManageInAppTemplates, getManageNotificationSubscriptions,
    getManageNotificationTypes, publishManageInAppTemplate, deleteManageInAppTemplate, resetManageInAppTemplate,
    rollbackManageInAppTemplate, signalLabel, updateManageInAppTemplate, type ManageInAppTemplate, type ManageInAppTemplateInput,
} from "@/api/manageNotifications";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {ApiErrorCode, apiErrorMessage} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {useSubscriptionToggle} from "./useSubscriptionToggle";
import {useManager} from "../ManagerShell";
import {InAppEditor} from "./InAppEditor";
import {NotificationPreview} from "./NotificationPreview";
import {inAppValidation} from "./inAppValidation";
import {orderedVersions, sameValue, sampleValues, templateMode, templateReadOnlyHint, toVariableDefs} from "./notificationModel";
import {TemplateActions} from "./TemplateActions";
import {TemplateHeader} from "./TemplateHeader";
import {TemplateStatusTag} from "./TemplateStatusTag";
import {TemplateVersions} from "./TemplateVersions";
import {NotFoundScreen} from "@/components/event/NotFoundScreen";

const BASE = "/manage/notifications";

function inputOf(template: ManageInAppTemplate): ManageInAppTemplateInput {
    return {
        NotificationType: template.NotificationType, Title: template.Title, Body: template.Body,
        TitleEn: template.TitleEn, BodyEn: template.BodyEn,
        Link: template.Link, Icon: template.Icon, Tone: template.Tone, AccentColor: template.AccentColor,
        Surface: template.Surface, AutoDismissMs: template.AutoDismissMs,
        Actions: template.Actions, Dismissible: template.Dismissible,
    };
}

// The page of one in-app template of the event, laid out like admin's: header
// with the actions, versions, the fields on the left and the live preview on
// the right. The platform template is read-only until the event copies it.
export function InAppTemplatePage({signal, versionID}: {signal: string; versionID?: string}) {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const router = useRouter();
    const queryClient = useQueryClient();
    const subscriptions = useQuery({queryKey: ["event-manage-notification-subscriptions", eventID], queryFn: () => getManageNotificationSubscriptions(eventID), refetchOnWindowFocus: false});
    const templates = useQuery({queryKey: ["event-manage-in-app-templates", eventID], queryFn: () => getManageInAppTemplates(eventID), refetchOnWindowFocus: false});
    const types = useQuery({queryKey: ["event-manage-notification-types", eventID], queryFn: () => getManageNotificationTypes(eventID), refetchOnWindowFocus: false});
    const [drafts, setDrafts] = useSessionDraftState<Record<string, ManageInAppTemplateInput>>(`in-app-templates-${signal}`, {});
    const [busy, setBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    // Which language of the two text fields is shown (and previewed).
    const [textLang, setTextLang] = useState<"uk" | "en">("uk");
    const href = (id?: string) => `${BASE}/${encodeURIComponent(signal)}${id ? `?id=${id}` : ""}`;

    const rows = (subscriptions.data ?? []).filter(row => row.Channel === "in_app");
    const subscription = rows.find(item => item.SignalType === signal);
    const versions = orderedVersions(templates.data ?? [], signal);
    const template = versions.find(item => item.ID === versionID) ?? versions[0];
    const mode = templateMode(template);
    const type = types.data?.find(item => item.Type === signal);
    const saved = template ? inputOf(template) : null;
    const draft = template ? drafts[template.ID] ?? saved : null;
    const dirty = !!(saved && draft && !sameValue(saved, draft));
    useDraftDirty(`in-app-templates-${signal}`, Object.entries(drafts).some(([id, value]) => {const original = templates.data?.find(item => item.ID === id); return !original || !sameValue(value, inputOf(original));}));
    const validation = draft ? inAppValidation(draft) : "";
    const editable = !!(canManage && mode === "edit");
    const ownVersions = versions.filter(item => item.Source === "event");

    // `inline` takes the error text instead of a toast (an error inside a dialog).
    async function run(action: () => Promise<unknown>, success: string, failure: string, refresh = true, inline?: (text: string) => void): Promise<boolean> {
        if (!canManage || busy) return false;
        setBusy(true);
        try {
            await action();
            if (refresh) await Promise.all([
                queryClient.invalidateQueries({queryKey: ["event-manage-notification-subscriptions", eventID]}),
                queryClient.invalidateQueries({queryKey: ["event-manage-in-app-templates", eventID]}),
            ]);
            toast.success(success);
            return true;
        } catch (error) {
            // A refused link or button address has its own message; every other error keeps the generic one.
            const message = error instanceof ManageApiError && error.code === ApiErrorCode.TemplateLinkInvalid ? apiErrorMessage(error.code, failure) : failure;
            if (inline) inline(failureText(error, message)); else toastFailure(error, message);
            return false;
        } finally {setBusy(false);}
    }

    function mutate(action: () => Promise<ManageInAppTemplate>, success: string, refresh = true) {
        const submitted = template ? drafts[template.ID] : undefined;
        const sourceID = template?.ID;
        return run(async () => {
            const result = await action();
            queryClient.setQueryData<ManageInAppTemplate[]>(["event-manage-in-app-templates", eventID], current => current?.some(item => item.ID === result.ID) ? current.map(item => item.ID === result.ID ? result : item) : [...(current ?? []), result]);
            setDrafts(current => {if (result.ID === sourceID && current[result.ID] !== submitted) return current; const next = {...current}; delete next[result.ID]; return next;});
            router.replace(href(result.ID));
        }, success, t("manage.notifications.updateError"), refresh);
    }

    async function save() {
        if (!editable || !dirty || validation || busy || !template || !draft) return;
        setSaving(true);
        try {await mutate(() => updateManageInAppTemplate(eventID, template.ID, draft), t("manage.notifications.draftSaved"), false);}
        finally {setSaving(false);}
    }

    const toggleSubscription = useSubscriptionToggle(eventID, canManage, {success: t("manage.notifications.showUpdated"), failure: t("manage.notifications.showError")});
    const toggle = (enabled: boolean) => {if (subscription) toggleSubscription(subscription.SignalType, subscription.Channel, enabled);};

    if (subscriptions.isPending || templates.isPending) return <EventLoading event={event} label={t("manage.notifications.loading")} />;
    if (subscriptions.isError || templates.isError) return <EventLoadError message={t("manage.notifications.loadError")} error={subscriptions.error ?? templates.error} onRetry={() => {void subscriptions.refetch(); void templates.refetch();}} />;
    if (!channelSignals(rows, "in_app").includes(signal)) return <div className="event-manage-settings"><NotFoundScreen block title={t("manage.notifications.templateNotFoundTitle")} body={t("manage.notifications.templateNotFound")} /></div>;

    const label = signalLabel(signal);
    // One orange notice under the header: the untouched platform template, or a read-only copy (published/older version). A draft has none.
    const readOnlyHint = templateReadOnlyHint(mode, canManage);
    return <div className="event-manage-settings event-template-page">
        <TemplateHeader backHref={BASE} backLabel={t("manage.nav.notificationsOnSite")} title={label.title} tag={<TemplateStatusTag status={mode === "platform" || mode === "none" ? "platform" : template!.Status} />}
            actions={<>
                {subscription && <EventSwitch checked={subscription.Enabled} disabled={!canManage || subscription.Required} ariaLabel={t("manage.notifications.switchHeadLabel")} label={t("manage.notifications.switchShort")} onCheckedChange={toggle} />}
                {editable && <EventButton saveDirty={dirty} busy={saving} busyLabel={t("common.busy.saving")} className="ib-btn ib-btn--primary" type="button" disabled={!!validation || busy} onClick={() => void save()}>{t("manage.notifications.saveDraft")}</EventButton>}
                {editable && !dirty && <button className="ib-btn" type="button" disabled={!!validation || busy} onClick={() => void mutate(() => publishManageInAppTemplate(eventID, template!), t("manage.notifications.published"))}>{t("manage.notifications.publish")}</button>}
                <TemplateActions mode={mode} canManage={canManage} busy={busy}
                    onCustomize={() => void mutate(() => customizeManageInAppTemplate(eventID, template!), t("manage.notifications.customized"))}
                    onEdit={() => void mutate(() => rollbackManageInAppTemplate(eventID, template!), t("manage.notifications.draftFromPublished"))}
                    onRestore={() => void mutate(() => rollbackManageInAppTemplate(eventID, template!), t("manage.notifications.draftFromPrevious"))}
                    onDeleteDraft={async () => { let failed = ""; const id = template!.ID; const done = await run(() => deleteManageInAppTemplate(eventID, id), t("manage.notifications.draftDeleted"), t("manage.notifications.deleteDraftError"), true, text => {failed = text;}); if (done) {setDrafts(current => {const next = {...current}; delete next[id]; return next;}); router.replace(href());} return done || failed; }}
                    onReset={async () => { let failed = ""; const done = await run(() => resetManageInAppTemplate(eventID, signal), t("manage.notifications.platformTemplateRestored"), t("manage.notifications.restoreError"), true, text => {failed = text;}); if (done) router.replace(href()); return done || failed; }} />
            </>} />
        {readOnlyHint && <p className="event-template-page__hint" role="note" data-testid="template-notice">{readOnlyHint}</p>}
        {ownVersions.length > 0 && template && <TemplateVersions versions={ownVersions.map(item => ({ID: item.ID, Status: item.Status, UpdatedAt: item.UpdatedAt, PublishedAt: item.PublishedAt, Heading: item.Title}))} currentId={template.ID} hrefFor={href}
            canManage={canManage} dirty={dirty} busy={busy} onRestore={id => mutate(() => rollbackManageInAppTemplate(eventID, ownVersions.find(item => item.ID === id)!), t("manage.notifications.draftFromPrevious"))} />}
        {label.description && <p className="event-template-page__intro">{label.description}</p>}
        {template && draft ? <div className="event-template-grid">
            <div className="event-template-grid__fields">
                <InAppEditor draft={draft} textLang={textLang} onTextLang={setTextLang} disabled={!editable} variables={toVariableDefs(type?.Variables ?? [])} onChange={next => setDrafts(current => ({...current, [template.ID]: next}))} />
            </div>
            <div className="event-template-grid__preview">
                <h2>{t("manage.notifications.preview")}</h2>
                <NotificationPreview inApp={{template: textLang === "en" ? {...draft, Title: draft.TitleEn || draft.Title, Body: draft.BodyEn || draft.Body} : draft, values: sampleValues(type, event.Name)}} />
                <small>{t("manage.notifications.previewHint")}</small>
            </div>
        </div> : <EmptyState picture="list" message={t("manage.notifications.noTemplate")} />}
    </div>;
}
