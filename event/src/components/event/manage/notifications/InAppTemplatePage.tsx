"use client";

import {isVersionConflict} from "@/api/versionConflict";
import {AutosaveState} from "@ui/page/AutosaveState";
import {useDraftAutosave} from "@ui/page/useDraftAutosave";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, useRef} from "react";
import {useDraftRouter as useRouter} from "@/components/event/manage/manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {failureText, toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {
    channelSignals, customizeManageInAppTemplate, getManageInAppTemplates, getManageNotificationSubscriptions,
    getManageNotificationTypes, publishManageInAppTemplate, deleteManageInAppTemplate, resetManageInAppTemplate,
    rollbackManageInAppTemplate, signalLabel, updateManageInAppTemplate, type ManageInAppTemplate, type ManageInAppTemplateInput,
    sendManageInAppTemplateTest} from "@/api/manageNotifications";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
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
import {TemplateFrame} from "./TemplateFrame";
import {ManageFieldHelp} from "../ManageFieldLabel";
import {inAppLines, lineDiff} from "@ui/templates/versions/templateDiff";
import {diffLabels} from "@ui/templates/versions/diffLabels";
import {TemplateStatusTag} from "./TemplateStatusTag";
import {TemplateTestDialog} from "./TemplateTestDialog";
import {TemplateVersions} from "./TemplateVersions";
import {NotFoundScreen} from "@/components/event/NotFoundScreen";

const BASE = "/manage/notifications/templates/site";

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
    // The moment of the template each typed text was started from, and what this editor wrote last: the server refuses a
    // write over somebody else's newer text.
    const [bases, setBases] = useSessionDraftState<Record<string, string>>(`in-app-template-bases-${signal}`, {}, {dirty: () => false});
    const written = useRef<Record<string, string>>({});
    const conflict = () => toastConflict(t("manage.content.draft.conflict"), () => {written.current = {}; setDrafts({}); void templates.refetch();});
    const [busy, setBusy] = useState(false);
    // Which language of the two text fields is shown (and previewed).
    const [textLang, setTextLang] = useState<"uk" | "en">("uk");
    const [versionsOpen, setVersionsOpen] = useState(false);
    const [testing, setTesting] = useState(false);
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
            if (isVersionConflict(error)) {conflict(); return false;}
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

    // The draft saves itself; «Опублікувати» gives it out.
    async function keepDraft() {
        if (!template || !draft) return;
        const sourceID = template.ID, submitted = drafts[sourceID];
        const result = await updateManageInAppTemplate(eventID, sourceID, draft, written.current[sourceID] ?? bases[sourceID]);
        written.current[result.ID] = result.UpdatedAt;
        setBases(current => ({...current, [result.ID]: result.UpdatedAt}));
        queryClient.setQueryData<ManageInAppTemplate[]>(["event-manage-in-app-templates", eventID], current => current?.some(item => item.ID === result.ID) ? current.map(item => item.ID === result.ID ? result : item) : [...(current ?? []), result]);
        setDrafts(current => {if (current[sourceID] !== submitted) return current; const next = {...current}; delete next[sourceID]; return next;});
        if (result.ID !== sourceID) router.replace(href(result.ID));
    }
    const autosave = useDraftAutosave({
        body: JSON.stringify([template?.ID, draft]), dirty, valid: !validation, enabled: editable && !busy, save: keepDraft,
        onError: error => {
            if (isVersionConflict(error)) {conflict(); return false;}
            toastFailure(error, error instanceof ManageApiError && error.code === ApiErrorCode.TemplateLinkInvalid ? apiErrorMessage(error.code, t("manage.notifications.updateError")) : t("manage.notifications.updateError"));
            return !(error instanceof ManageApiError);
        },
    });

    async function publish() {
        if (!template || !await autosave.flush()) return;
        const latest = queryClient.getQueryData<ManageInAppTemplate[]>(["event-manage-in-app-templates", eventID])?.find(item => item.ID === template.ID) ?? template;
        await mutate(() => publishManageInAppTemplate(eventID, latest), t("manage.notifications.published"));
    }

    function change(input: ManageInAppTemplateInput) {
        if (!template) return;
        if (!drafts[template.ID]) {
            delete written.current[template.ID];
            setBases(current => ({...current, [template.ID]: template.UpdatedAt}));
        }
        setDrafts(current => ({...current, [template.ID]: input}));
    }

    const toggleSubscription = useSubscriptionToggle(eventID, canManage, {success: t("manage.notifications.showUpdated"), failure: t("manage.notifications.showError")});
    const toggle = (enabled: boolean) => {if (subscription) toggleSubscription(subscription.SignalType, subscription.Channel, enabled);};

    if (subscriptions.isPending || templates.isPending) return <EventLoading event={event} label={t("manage.notifications.loading")} />;
    if (subscriptions.isError || templates.isError) return <EventLoadError message={t("manage.notifications.loadError")} error={subscriptions.error ?? templates.error} onRetry={() => {void subscriptions.refetch(); void templates.refetch();}} />;
    if (!channelSignals(rows, "in_app").includes(signal)) return <div className="event-manage-settings"><NotFoundScreen block title={t("manage.notifications.templateNotFoundTitle")} body={t("manage.notifications.templateNotFound")} /></div>;

    const label = signalLabel(signal);
    // One line under the name: the untouched platform template, or a read-only copy (published/older version).
    const readOnlyHint = templateReadOnlyHint(mode, canManage);
    const editor = <>
        <div className="event-template-editor__title"><h1>{label.title}</h1><TemplateStatusTag status={mode === "platform" || mode === "none" ? "platform" : template!.Status}/>{label.description && <ManageFieldHelp title={label.title} help={label.description}/>}</div>
        {readOnlyHint && <p className="event-template-editor__hint" role="note" data-testid="template-notice">{readOnlyHint}</p>}
        {subscription && <EventSwitch checked={subscription.Enabled} disabled={!canManage || subscription.Required} ariaLabel={t("manage.notifications.switchHeadLabel")} label={t("manage.notifications.switchShort")} onCheckedChange={toggle} />}
        {template && draft ? <InAppEditor draft={draft} textLang={textLang} onTextLang={setTextLang} disabled={!editable} variables={toVariableDefs(type?.Variables ?? [])} onChange={change} />
            : <EmptyState picture="list" message={t("manage.notifications.noTemplate")} />}
    </>;
    return <>
        <TemplateFrame back={BASE} backLabel={t("manage.nav.notificationsOnSite")} editor={editor}
            languages={template && draft && <div className="ib-seg ib-seg--sm" role="group" aria-label={t("manage.notifications.textLanguage")}>
                {(["uk", "en"] as const).map(lang => <button key={lang} type="button" aria-pressed={textLang === lang} onClick={() => setTextLang(lang)}>{lang.toUpperCase()}</button>)}
            </div>}
            preview={template && draft && <>
                <div className="event-template-editor__title"><h2 className="event-template-editor__hint">{t("manage.notifications.preview")}</h2><ManageFieldHelp title={t("manage.notifications.preview")} help={t("manage.notifications.previewHint")}/></div>
                <NotificationPreview inApp={{template: textLang === "en" ? {...draft, Title: draft.TitleEn || draft.Title, Body: draft.BodyEn || draft.Body} : draft, values: sampleValues(type, event.Name)}} />            </>}
            actions={<TemplateActions mode={mode} canManage={canManage} busy={busy}
                save={editable && <AutosaveState status={autosave.status} className="event-draft-bar__state" />}
                publish={editable && <button className="ib-btn ib-btn--primary" type="button" disabled={!!validation || busy} onClick={() => void publish()}>{t("manage.notifications.publish")}</button>}
                onTest={template ? () => setTesting(true) : undefined}
                onVersions={ownVersions.length > 0 ? () => setVersionsOpen(true) : undefined}
                onCustomize={() => void mutate(() => customizeManageInAppTemplate(eventID, template!), t("manage.notifications.customized"))}
                onEdit={() => void mutate(() => rollbackManageInAppTemplate(eventID, template!), t("manage.notifications.draftFromPublished"))}
                onRestore={() => void mutate(() => rollbackManageInAppTemplate(eventID, template!), t("manage.notifications.draftFromPrevious"))}
                onDeleteDraft={async () => { let failed = ""; const id = template!.ID; const done = await run(() => autosave.run(() => deleteManageInAppTemplate(eventID, id)), t("manage.notifications.draftDeleted"), t("manage.notifications.deleteDraftError"), true, text => {failed = text;}); if (done) {setDrafts(current => {const next = {...current}; delete next[id]; return next;}); router.replace(href());} return done || failed; }}
                onReset={async () => { let failed = ""; const done = await run(() => resetManageInAppTemplate(eventID, signal), t("manage.notifications.platformTemplateRestored"), t("manage.notifications.restoreError"), true, text => {failed = text;}); if (done) router.replace(href()); return done || failed; }} />} />
        {template && testing && <TemplateTestDialog inbox title={t("manage.email.sendTest")} note={dirty ? t("manage.email.testSavedOnly") : undefined} variables={type?.Variables ?? []}
            send={async values => {await autosave.flush(); return sendManageInAppTemplateTest(eventID, template.ID, values);}} onClose={() => setTesting(false)} />}
        {template && <TemplateVersions open={versionsOpen} onOpenChange={setVersionsOpen} currentId={template.ID} hrefFor={href} canManage={canManage} dirty={dirty} busy={busy}
            versions={ownVersions.map(item => ({ID: item.ID, Status: item.Status, UpdatedAt: item.UpdatedAt, PublishedAt: item.PublishedAt, Heading: item.Title, lines: inAppLines(item, diffLabels(t).inApp)}))}
            compare={lineDiff} onRestore={id => mutate(() => rollbackManageInAppTemplate(eventID, ownVersions.find(item => item.ID === id)!), t("manage.notifications.draftFromPrevious"))} />}
    </>;
}
