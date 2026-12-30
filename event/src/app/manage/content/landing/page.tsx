"use client";

import {isVersionConflict} from "@/api/versionConflict";
import {ApiErrorCode, errorDetailCode} from "@/api/apiErrors";
import {savedToast} from "@/components/ui/feedback";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {eventRunning} from "@/components/event/manage/tasksClosing";
import {useDraftAutosave} from "@ui/page/useDraftAutosave";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useMemo, useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import toast from "react-hot-toast";
import {failureText, toastConflict} from "@/components/ui/toastApiError";
import {discardManageLandingDraft, getManageContent, getManageContentVariables, ManageApiError, publishManageLanding, putManageLanding, unpublishManageLanding, type ManageContent} from "@/api/manage";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {BlockStackEditor, type BuilderSide} from "@/components/event/manage/BlockStackEditor";
import {DraftBar, PhoneDraftState} from "@/components/event/manage/DraftBar";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {GUEST_VIEW_HREF} from "@/utils/useGuestView";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {validateLanding} from "@/components/event/manage/validatePageBlocks";
import {landingPublished} from "@/components/event/manage/publication";
import type {ContentDocument} from "@/types/eventContent";
import {sameValue} from "@/components/event/manage/notifications/notificationModel";

export default function ManageLandingPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const queryClient = useQueryClient();
    const eventID = event.EventID;
    const content = useQuery({
        queryKey: ["event-management-content", eventID],
        queryFn: () => getManageContent(eventID),
        refetchInterval: false, refetchOnWindowFocus: false,
    });
    const variables = useQuery({
        queryKey: ["event-management-content-variables", eventID],
        queryFn: () => getManageContentVariables(eventID),
        refetchInterval: false, refetchOnWindowFocus: false,
    });
    const [edited, setEdited] = useSessionDraftState<{eventID: string; draft: ContentDocument; version?: string} | null>("landing", null);
    // The version the next write of this text is made against: what it was started from, then what this editor wrote.
    const written = useRef<string | undefined>(undefined);
    const baseVersion = () => written.current ?? edited?.version ?? content.data?.Version;
    const [side, setSide] = useState<BuilderSide>("block");
    const [busy, setBusy] = useState<"save" | "publish" | "discard" | null>(null);

    // Taking the page away from guests while the event runs is confirmed first.
    const [hiding, setHiding] = useState(false);
    // “Show to guests” saves at once, one change after another; the last choice wins.
    const showChoice = useRef(0);

    // The editor starts from the saved draft; the site keeps the published landing.
    const saved = content.data ? content.data.LandingDraft ?? content.data.Landing : null;
    const draft = edited?.eventID === eventID ? edited.draft : saved;
    const dirty = !!draft && !!saved && !sameValue(draft, saved);
    useDraftDirty("landing", saved ? dirty : undefined);
    const catalog = useMemo(() => (variables.data ?? []).filter(variable => variable.audience === 0), [variables.data]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers inside read the language; t changes with it
    const validation = useMemo(() => draft && variables.data ? validateLanding(draft, catalog, event.PreviewPicture ?? "") : null, [t, draft, variables.data, catalog, event.PreviewPicture]);
    const publicValues = useMemo(() => Object.fromEntries(catalog.map(variable => [variable.name, content.data?.Variables[variable.name] ?? null])), [content.data?.Variables, catalog]);

    function failureMessage(error: unknown, fallbackKey: string): string {
        const status = error instanceof ManageApiError ? error.status : 0;
        if (error instanceof ManageApiError && errorDetailCode(error.code) === ApiErrorCode.LandingRequired) return t("manage.content.landing.hideLocked");
        return failureText(error, status === 403 ? t("manage.content.landing.forbidden") : status === 400 ? t("manage.content.landing.rejected") : status === 404 ? t("manage.content.page.gone") : t(fallbackKey));
    }
    function failure(error: unknown, fallbackKey: string) {
        if (isVersionConflict(error)) toastConflict(t("manage.content.draft.conflict"), () => {written.current = undefined; setEdited(null); void content.refetch();});
        else toast.error(failureMessage(error, fallbackKey));
    }

    async function saveDraft() {
        if (!draft) return;
        written.current = await putManageLanding(eventID, draft, baseVersion()) || undefined;
        queryClient.setQueryData<ManageContent>(["event-management-content", eventID], current => current && {...current, LandingDraft: draft, Version: written.current ?? current.Version});
        setEdited(current => current?.draft === draft ? null : current && {...current, version: written.current});
    }
    const autosave = useDraftAutosave({body: JSON.stringify(draft), dirty, valid: !validation, enabled: canManage && !busy, save: saveDraft, onError: error => {failure(error, "manage.content.page.saveFailed"); return !isVersionConflict(error);}});

    async function publish() {
        if (!canManage || validation || busy || !draft) return;
        setBusy("publish");
        try {
            if (!await autosave.flush()) return;
            await publishManageLanding(eventID, queryClient.getQueryData<ManageContent>(["event-management-content", eventID])?.Version);
            queryClient.setQueryData(["event-management-content", eventID], {...content.data!, Landing: draft, LandingDraft: null});
            setEdited(current => current?.draft === draft ? null : current);
            toast.success(t("manage.content.landing.published"));
        } catch (error) { failure(error, "manage.content.page.publishFailed"); } finally { setBusy(null); }
    }

    // Whether the event has a main page at all. The switch answers at once; off keeps the text as the draft.
    function showToGuests(shown: boolean) {
        // The server keeps the main page of a published event that takes registrations: say so, promise nothing.
        if (!shown && event.Registration !== 0 && event.Status !== 0 && event.Status !== 4) {toast.error(t("manage.content.landing.hideLocked")); return;}
        if (!shown && !hiding && eventRunning(event)) {setHiding(true); return;}
        setHiding(false);
        if (!canManage || busy || !content.data || !draft) return;
        if (shown && !draft.blocks.length) {toast.error(t("manage.content.landing.showEmpty")); return;}
        if (shown && validation) {toast.error(t("manage.content.landing.rejected")); return;}
        const key = ["event-management-content", eventID];
        const before = queryClient.getQueryData<ManageContent>(key) ?? content.data;
        const choice = ++showChoice.current;
        queryClient.setQueryData(key, shown ? {...before, Landing: draft, LandingDraft: null} : {...before, Landing: {blocks: []}, LandingDraft: before.LandingDraft ?? before.Landing});
        if (shown) setEdited(current => current?.draft === draft ? null : current);
        void autosave.run(async () => {
            try {
                if (shown) {
                    written.current = await putManageLanding(eventID, draft, baseVersion()) || undefined;
                    queryClient.setQueryData<ManageContent>(key, current => current && {...current, Version: written.current ?? current.Version});
                    await publishManageLanding(eventID, written.current);
                }
                else await unpublishManageLanding(eventID);
                savedToast(t, "saved.guests");
            } catch (error) {
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                if (choice === showChoice.current) failure(error, "manage.content.page.publishFailed");
            }
        });
    }

    // Runs from the confirm dialog: the error text stays inside it.
    async function discardDraft(): Promise<string | null> {
        if (!canManage || busy || !content.data?.LandingDraft) return null;
        setBusy("discard");
        try {
            await discardManageLandingDraft(eventID);
            written.current = undefined;
            void queryClient.invalidateQueries({queryKey: ["event-management-content", eventID], exact: true});
            queryClient.setQueryData(["event-management-content", eventID], {...content.data, LandingDraft: null});
            setEdited(null);
            toast.success(t("manage.content.page.discarded"));
            return null;
        } catch (error) { return failureMessage(error, "manage.content.page.discardFailed"); } finally { setBusy(null); }
    }

    if (content.isError || variables.isError) return <EventLoadError message={t("manage.content.landing.loadFailed")} error={content.error ?? variables.error} onRetry={() => void Promise.all([content.refetch(), variables.refetch()])} />;
    if (content.isPending || variables.isPending || !draft) return <EventLoading event={event} label={t("manage.content.landing.loading")} />;

    const shown = landingPublished(content.data);
    const onSite = shown && event.Status !== 0 && event.Status !== 4;
    return <div className="event-manage-content event-page-wide event-page-editor">
        <PageName>{t("manage.content.landing.title")}</PageName>
        <PageAction>
            <div className="event-guests-switch">
                <EventSwitch checked={shown} disabled={!canManage} label={t("manage.content.landing.show")} onCheckedChange={showToGuests} />
                <ManageFieldHelp title={t("manage.content.landing.show")} help={t("manage.content.landing.showHelp")} />
            </div>
            <DraftBar state={{dirty, hasDraft: !!content.data.LandingDraft, published: shown}} autosave={autosave.status} busy={busy} canManage={canManage} invalid={!!validation} openHref={onSite ? GUEST_VIEW_HREF : undefined} publishBySwitch={!shown}
                onPublish={() => void publish()} onRevertLocal={() => setEdited(null)} onDiscardDraft={discardDraft} />
        </PageAction>
        <ConfirmDialog open={hiding} onCancel={() => setHiding(false)} tone="danger" title={t("manage.content.landing.hideTitle")} description={t("manage.content.landing.hideBody")}
            confirmLabel={t("manage.content.landing.hideConfirm")} busyLabel={t("common.busy.saving")} onConfirm={() => showToGuests(false)} />
        {!canManage && <div className="event-manage-notice" role="status">{t("manage.content.landing.readOnly")}</div>}
        {event.Status === 0 && shown && <div className="event-manage-notice" role="status">{t("manage.content.landing.siteUnpublished")}</div>}
        <BlockStackEditor editorKey={`landing:${eventID}`} eventID={eventID} coverImage={event.PreviewPicture ?? ""} document={draft} catalog={catalog} values={publicValues} validation={validation}
            canEdit={canManage} side={side} onSideChange={setSide} pageOnPhoneOnly landing
            pageSettings={<PhoneDraftState state={{dirty, hasDraft: !!content.data.LandingDraft, published: shown}} autosave={autosave.status} openHref={onSite ? GUEST_VIEW_HREF : undefined}>
                <EventSwitch checked={shown} disabled={!canManage} label={t("manage.content.landing.show")} onCheckedChange={showToGuests} />
            </PhoneDraftState>} previewTitle={event.Name} previewClassName="event-landing ib-blocks"
            onChange={update => setEdited(previous => {
                const current = previous?.eventID === eventID ? previous.draft : saved;
                const kept = previous?.eventID === eventID ? previous : undefined;
                if (!kept) written.current = undefined;
                return current ? {eventID, draft: update(current), version: kept ? kept.version : content.data?.Version} : previous;
            })} />
    </div>;
}
