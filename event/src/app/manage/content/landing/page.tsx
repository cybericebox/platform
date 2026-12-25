"use client";

import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useMemo, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {ArrowUpRight} from "lucide-react";
import Link from "next/link";
import toast from "react-hot-toast";
import {failureText} from "@/components/ui/toastApiError";
import {discardManageLandingDraft, getManageContent, getManageContentVariables, ManageApiError, publishManageLanding, putManageLanding} from "@/api/manage";
import {BlockStackEditor} from "@/components/event/manage/BlockStackEditor";
import {DraftBar} from "@/components/event/manage/DraftBar";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {validateLanding} from "@/components/event/manage/validatePageBlocks";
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
    const [edited, setEdited] = useSessionDraftState<{eventID: string; draft: ContentDocument} | null>("landing", null);
    const [busy, setBusy] = useState<"save" | "publish" | "discard" | null>(null);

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
        return failureText(error, status === 403 ? t("manage.content.landing.forbidden") : status === 400 ? t("manage.content.landing.rejected") : status === 404 ? t("manage.content.page.gone") : t(fallbackKey));
    }
    function failure(error: unknown, fallbackKey: string) {
        toast.error(failureMessage(error, fallbackKey));
    }

    async function saveDraft(): Promise<boolean> {
        if (!draft || !content.data) return false;
        await putManageLanding(eventID, draft);
        queryClient.setQueryData(["event-management-content", eventID], {...content.data, LandingDraft: draft});
        setEdited(current => current?.draft === draft ? null : current);
        return true;
    }

    async function save() {
        if (!canManage || !dirty || validation || busy) return;
        setBusy("save");
        try {
            await saveDraft();
            toast.success(t("manage.content.page.draftSaved"));
        } catch (error) { failure(error, "manage.content.page.saveFailed"); } finally { setBusy(null); }
    }

    async function publish() {
        if (!canManage || validation || busy || !draft) return;
        setBusy("publish");
        try {
            if (dirty) await saveDraft();
            await publishManageLanding(eventID);
            queryClient.setQueryData(["event-management-content", eventID], {...content.data!, Landing: draft, LandingDraft: null});
            setEdited(current => current?.draft === draft ? null : current);
            toast.success(t("manage.content.landing.published"));
        } catch (error) { failure(error, "manage.content.page.publishFailed"); } finally { setBusy(null); }
    }

    // Runs from the confirm dialog: the error text stays inside it.
    async function discardDraft(): Promise<string | null> {
        if (!canManage || busy || !content.data?.LandingDraft) return null;
        setBusy("discard");
        try {
            await discardManageLandingDraft(eventID);
            queryClient.setQueryData(["event-management-content", eventID], {...content.data, LandingDraft: null});
            setEdited(null);
            toast.success(t("manage.content.page.discarded"));
            return null;
        } catch (error) { return failureMessage(error, "manage.content.page.discardFailed"); } finally { setBusy(null); }
    }

    if (content.isError || variables.isError) return <EventLoadError message={t("manage.content.landing.loadFailed")} error={content.error ?? variables.error} onRetry={() => void Promise.all([content.refetch(), variables.refetch()])} />;
    if (content.isPending || variables.isPending || !draft) return <EventLoading event={event} label={t("manage.content.landing.loading")} />;

    return <div className="event-manage-content">
        <header className="event-manage-heading"><div><h1>{t("manage.content.landing.title")}</h1><p>{t("manage.content.landing.lead")}</p></div>{event.Status !== 0 && event.Status !== 4 && <Link className="ib-btn" href="/" target="_blank">{t("manage.content.landing.openOnSite")} <ArrowUpRight size={16} /></Link>}</header>
        {!canManage && <div className="event-manage-notice" role="status">{t("manage.content.landing.readOnly")}</div>}
        {event.Status === 0 && <div className="event-manage-notice" role="status">{t("manage.content.landing.siteUnpublished")}</div>}
        <DraftBar state={{dirty, hasDraft: !!content.data.LandingDraft, published: true}} busy={busy} canManage={canManage} invalid={!!validation}
            onSave={() => void save()} onPublish={() => void publish()} onRevertLocal={() => setEdited(null)} onDiscardDraft={discardDraft} />
        <BlockStackEditor editorKey={`landing:${eventID}`} eventID={eventID} coverImage={event.PreviewPicture ?? ""} document={draft} catalog={catalog} values={publicValues} validation={validation}
            canEdit={canManage} landing previewTitle={event.Name} previewClassName="event-landing ib-blocks"
            onChange={update => setEdited(previous => {
                const current = previous?.eventID === eventID ? previous.draft : saved;
                return current ? {eventID, draft: update(current)} : previous;
            })} />
    </div>;
}
