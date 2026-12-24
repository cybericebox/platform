"use client";

import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useId, useLayoutEffect, useMemo, useRef, useState} from "react";
import Link from "next/link";
import {EmptyState} from "@/components/ui/EmptyState";
import {useDraftRouter as useRouter} from "@/components/event/manage/manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {ArrowUpRight, ChevronDown, Trash2} from "lucide-react";
import toast from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {failureText, toastConflict} from "@/components/ui/toastApiError";
import {createManagePage, deleteManagePage, discardManagePageDraft, editablePage, getManageConfig, getManageContent, getManageContentVariables, getManagePage, getManagePages, ManageApiError, type ManagePage, type ManagePageInput, publishManagePage, saveManagePageDraft} from "@/api/manage";
import type {ContentDocument} from "@/types/eventContent";
import {FieldLabel} from "./PageBlockEditor";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useManager} from "./ManagerShell";
import {EventLoading} from "../EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {validateLanding} from "./validatePageBlocks";
import {reservedPageSlugs} from "../content/pageSlugs";
import {beforeChallenges, comparePageOrder} from "../content/pageNavigationOrder";
import {BlockStackEditor} from "./BlockStackEditor";
import {DraftBar} from "./DraftBar";
import {useRevealFirstError} from "./useRevealFirstError";
import {sameValue} from "./notifications/notificationModel";

const emptyPage: ManagePageInput = {
    Slug: "", Title: "", Document: {blocks: []}, Visibility: 0, Navigation: 1, NavigationAfter: "",
};

// The page's current navbar place as a placement choice ("after …").
function currentPlacement(page: ManagePage | undefined, pages: ManagePage[], scoreboardShown: boolean): string {
    const ordered = pages.filter(item => item.PublishedAt && item.Navigation !== 0).sort(comparePageOrder);
    const others = ordered.filter(item => item.ID !== page?.ID);
    const index = ordered.findIndex(item => item.ID === page?.ID);
    const current = index < 0 ? null : ordered[index];
    const previous = index <= 0 ? null : ordered[index - 1];
    if (!current) return scoreboardShown ? others.filter(item => item.NavigationOrder >= 0).at(-1)?.ID ?? "results" : others.filter(item => item.NavigationOrder < 0 && !beforeChallenges(item.NavigationOrder)).at(-1)?.ID ?? "challenges";
    if (beforeChallenges(current.NavigationOrder)) return previous && beforeChallenges(previous.NavigationOrder) ? previous.ID : "first";
    if (current.NavigationOrder < 0) return previous && previous.NavigationOrder < 0 && !beforeChallenges(previous.NavigationOrder) ? previous.ID : "challenges";
    return previous && previous.NavigationOrder >= 0 ? previous.ID : "results";
}

export function CustomPageEditor({slug}: {slug?: string}) {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const router = useRouter();
    const queryClient = useQueryClient();
    const key = slug ?? "new";
    const isNew = !slug;
    const page = useQuery({queryKey: ["event-management-page", eventID, slug], queryFn: () => getManagePage(eventID, slug!), enabled: !isNew, retry: false, refetchOnWindowFocus: false});
    const pages = useQuery({queryKey: ["event-management-pages", eventID], queryFn: () => getManagePages(eventID), retry: false, refetchOnWindowFocus: false});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), retry: false, refetchOnWindowFocus: false});
    const content = useQuery({queryKey: ["event-management-content", eventID], queryFn: () => getManageContent(eventID), retry: false, refetchOnWindowFocus: false});
    const definitions = useQuery({queryKey: ["event-management-content-variables", eventID], queryFn: () => getManageContentVariables(eventID), retry: false, refetchOnWindowFocus: false});
    const [edited, setEdited] = useSessionDraftState<{key: string; value: ManagePageInput} | null>(`content-page-${key}`, null);
    const latestEdit = useRef(edited);
    useLayoutEffect(() => {latestEdit.current = edited;}, [edited]);
    const [detailsOpen, setDetailsOpen] = useState(true);
    const detailsID = useId();
    const [busy, setBusy] = useState<"save" | "publish" | "discard" | null>(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    // A new page shows a field's error once the field is left or after “Save” / “Publish”, never on the untouched form.
    const [touched, setTouched] = useState<ReadonlySet<"title" | "slug">>(() => new Set());
    const [attempted, setAttempted] = useState(false);
    const detailsRef = useRef<HTMLDivElement>(null);
    const revealFirstError = useRevealFirstError(detailsRef);
    const visible = (field: "title" | "slug") => !isNew || attempted || touched.has(field);
    const leave = (field: "title" | "slug") => () => setTouched(current => current.has(field) ? current : new Set(current).add(field));

    const existingPages = pages.data ?? [];
    const scoreboardShown = config.data?.ScoreboardVisibility !== 0;
    const placement = currentPlacement(page.data, existingPages, scoreboardShown);
    const saved: ManagePageInput = page.data ? editablePage(page.data) : {...emptyPage, NavigationAfter: placement};
    const draft = edited?.key === key ? edited.value : saved;
    // The results slot is no longer a navbar entry: a page after it reads as after Challenges.
    const shownPlacement = (draft.NavigationAfter || placement) === "results" ? "challenges" : draft.NavigationAfter || placement;
    const catalog = useMemo(() => (definitions.data ?? []).filter(item => item.audience <= draft.Visibility), [definitions.data, draft.Visibility]);
    const values = useMemo(() => Object.fromEntries(catalog.map(item => [item.name, content.data?.Variables[item.name] ?? null])), [catalog, content.data?.Variables]);
    const documentError = definitions.data ? validateLanding(draft.Document, catalog, event.PreviewPicture ?? "") : null;
    const slugTaken = existingPages.some(item => item.ID !== page.data?.ID && (item.Slug === draft.Slug || item.Draft?.Slug === draft.Slug));
    const slugError = reservedPageSlugs.has(draft.Slug) ? t("manage.content.page.slugReserved", {slug: draft.Slug}) :
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.Slug) || draft.Slug.length > 128 ? t("manage.content.page.slugInvalid") :
        slugTaken ? t("manage.content.page.slugTaken") :
        null;
    const titleError = !draft.Title.trim() || draft.Title.length > 255 ? t("manage.content.page.titleInvalid") : null;
    const validation = slugError ?? titleError ?? documentError;
    const shownTitleError = visible("title") ? titleError : null;
    const shownSlugError = visible("slug") ? slugError : null;
    const dirty = isNew ? !!edited && edited.key === key && !sameValue(draft, saved) : !sameValue({...saved, Navigation: saved.Visibility === 2 ? 0 : saved.Navigation}, payload());
    useDraftDirty(`content-page-${key}`, isNew ? !!edited && !sameValue(draft, saved) : page.data ? !!edited && dirty : undefined);
    const published = !!page.data?.PublishedAt;

    function change(next: ManagePageInput) {
        setEdited({key, value: next});
    }
    function changeDocument(update: (document: ContentDocument) => ContentDocument) {
        setEdited(previous => {
            const current = previous?.key === key ? previous.value : saved;
            return {key, value: {...current, Document: update(current.Document)}};
        });
        setDetailsOpen(false);
    }

    function payload(): ManagePageInput {
        return {...draft, Navigation: draft.Visibility === 2 ? 0 : draft.Navigation};
    }

    async function refresh() {
        await Promise.all([
            queryClient.invalidateQueries({queryKey: ["event-management-pages", eventID]}),
            queryClient.invalidateQueries({queryKey: ["event-navigation-pages", eventID]}),
            queryClient.invalidateQueries({queryKey: ["event-management-page", eventID]}),
        ]);
    }

    // After a save only the stored page changed: patch the list in place instead of refetching it, so nothing reloads under the editor.
    function patchPages(result: ManagePage) {
        queryClient.setQueryData<ManagePage[]>(["event-management-pages", eventID], current => !current ? current
            : current.some(item => item.ID === result.ID) ? current.map(item => item.ID === result.ID ? result : item) : [...current, result]);
        void queryClient.invalidateQueries({queryKey: ["event-navigation-pages", eventID]});
    }

    function failureMessage(error: unknown, fallbackKey: string): string {
        const status = error instanceof ManageApiError ? error.status : 0;
        return failureText(error, status === 400 ? t("manage.content.page.rejected") : status === 409 ? t("manage.content.page.conflict") : status === 404 ? t("manage.content.page.gone") : t(fallbackKey));
    }
    function failure(error: unknown, fallbackKey: string) {
        if (isVersionConflict(error)) toastConflict(t("manage.content.page.conflict"), () => {setEdited(null); void page.refetch();});
        else toast.error(failureMessage(error, fallbackKey));
    }

    // Stores the draft; returns the stored page.
    async function storeDraft(): Promise<ManagePage> {
        const result = isNew ? await createManagePage(eventID, payload()) : dirty ? await saveManagePageDraft(eventID, page.data!.ID, payload()) : page.data!;
        queryClient.setQueryData(["event-management-page", eventID, result.Draft?.Slug ?? result.Slug], result);
        if (!isNew) queryClient.setQueryData(["event-management-page", eventID, slug], result);
        return result;
    }

    // Pressing “Save” / “Publish” on an incomplete new page shows its errors and moves to the first one.
    function reveal() {
        setAttempted(true);
        setDetailsOpen(true);
        revealFirstError();
    }

    async function save() {
        if (validation && isNew && canManage && dirty && !busy) {reveal(); return;}
        if (!canManage || validation || !dirty || busy) return;
        setBusy("save");
        try {
            const result = await storeDraft();
            patchPages(result);
            setEdited(current => current?.value === draft ? null : current);
            toast.success(isNew ? t("manage.content.page.created") : t("manage.content.page.draftSaved"));
            const editorSlug = result.Draft?.Slug ?? result.Slug;
            if (editorSlug !== slug && (isNew || latestEdit.current === edited)) router.replace(`/manage/content/pages/${editorSlug}`);
        } catch (error) { failure(error, "manage.content.page.saveFailed"); } finally { setBusy(null); }
    }

    async function publish() {
        if (validation && isNew && canManage && !busy) {reveal(); return;}
        if (!canManage || validation || busy) return;
        setBusy("publish");
        try {
            const stored = await storeDraft();
            const result = await publishManagePage(eventID, stored.ID);
            queryClient.setQueryData(["event-management-page", eventID, result.Slug], result);
            if (!isNew) queryClient.setQueryData(["event-management-page", eventID, slug], result);
            patchPages(result);
            setEdited(current => current?.value === draft ? null : current);
            toast.success(t("manage.content.page.published"));
            if (result.Slug !== slug && (isNew || latestEdit.current === edited)) router.replace(`/manage/content/pages/${result.Slug}`);
        } catch (error) { failure(error, "manage.content.page.publishFailed"); } finally { setBusy(null); }
    }

    // Runs from the confirm dialog: the error text stays inside it.
    async function discardDraft(): Promise<string | null> {
        if (!canManage || busy || !page.data) return null;
        setBusy("discard");
        try {
            await discardManagePageDraft(eventID, page.data.ID);
            await refresh();
            setEdited(null);
            toast.success(t("manage.content.page.discarded"));
            if (page.data.Slug !== slug) router.replace(`/manage/content/pages/${page.data.Slug}`);
            return null;
        } catch (error) { return failureMessage(error, "manage.content.page.discardFailed"); } finally { setBusy(null); }
    }

    async function remove() {
        if (!page.data || !canManage) return;
        setBusy("discard");
        setDeleteError("");
        try {
            await deleteManagePage(eventID, page.data.ID);
            await Promise.all([
                queryClient.invalidateQueries({queryKey: ["event-management-pages", eventID]}),
                queryClient.invalidateQueries({queryKey: ["event-navigation-pages", eventID]}),
            ]);
            toast.success(t("manage.content.page.deleted"));
            router.replace("/manage/content/landing");
        } catch (error) {
            setDeleteError(failureText(error, t("manage.content.page.deleteFailed")));
            setBusy(null);
        }
    }

    // A new page has nothing to read: a viewer gets the shared read-only state.
    if (isNew && !canManage) return <div className="event-manage-content"><EmptyState picture="cards" message={t("manage.content.page.viewerCannotCreate")} /></div>;
    if (page.isError || pages.isError || config.isError || content.isError || definitions.isError) return <EventLoadError message={t("manage.content.page.loadFailed")} error={page.error ?? pages.error ?? config.error ?? content.error ?? definitions.error} onRetry={() => void Promise.all([page.refetch(), pages.refetch(), config.refetch(), content.refetch(), definitions.refetch()])} />;
    if ((!isNew && page.isPending) || pages.isPending || config.isPending || content.isPending || definitions.isPending) return <EventLoading event={event} label={t("manage.content.page.loading")} />;

    const settings = <div className={`event-manage-page-details${detailsOpen ? "" : " is-collapsed"}`} aria-label={t("manage.content.page.settings")}>
        <button className="event-manage-page-details__toggle" type="button" aria-expanded={detailsOpen} aria-controls={detailsID} onClick={() => setDetailsOpen(open => !open)}><span><strong>{t("manage.content.page.settings")}</strong><small>{draft.Title || t("manage.content.page.new")} · {draft.Visibility === 2 ? t("manage.content.page.visibilityModerators") : draft.Visibility === 1 ? t("manage.content.page.visibilityParticipants") : t("manage.content.page.visibilityPublic")}</small></span><ChevronDown size={18} aria-hidden="true" /></button>
        {detailsOpen && <div className="event-manage-page-details__fields" id={detailsID} ref={detailsRef}>
            <div className="event-manage-field"><FieldLabel htmlFor={`${detailsID}-title`} label={t("manage.content.page.title")} required help={t("manage.content.page.titleHelp")} /><input id={`${detailsID}-title`} className={`event-manage-input${shownTitleError ? " is-invalid" : ""}`} aria-label={t("manage.content.page.title")} aria-invalid={!!shownTitleError} aria-describedby={shownTitleError ? `${detailsID}-title-error` : undefined} value={draft.Title} required disabled={!canManage || (isNew && !!busy)} onChange={e => change({...draft, Title: e.target.value})} onBlur={leave("title")} maxLength={255} />{shownTitleError && <p className="event-content-editor__field-error" id={`${detailsID}-title-error`} role="alert">{shownTitleError}</p>}</div>
            <div className="event-manage-field"><FieldLabel htmlFor={`${detailsID}-slug`} label={t("manage.content.page.slug")} required help={t("manage.content.page.slugHelp")} /><div className="event-manage-page-slug"><span>/</span><input id={`${detailsID}-slug`} className={`event-manage-input${shownSlugError ? " is-invalid" : ""}`} aria-label={t("manage.content.page.slugLabel")} aria-invalid={!!shownSlugError} aria-describedby={shownSlugError ? `${detailsID}-slug-error` : undefined} value={draft.Slug} required disabled={!canManage || (isNew && !!busy)} onChange={e => change({...draft, Slug: e.target.value.toLowerCase()})} onBlur={leave("slug")} maxLength={128} /></div>{shownSlugError && <p className="event-content-editor__field-error" id={`${detailsID}-slug-error`} role="alert">{shownSlugError}</p>}</div>
            <div className="event-manage-field"><FieldLabel label={t("manage.content.page.access")} required help={t("manage.content.page.accessHelp")} /><EventSelect ariaLabel={t("manage.content.page.accessLabel")} value={String(draft.Visibility)} disabled={!canManage || (isNew && !!busy)} options={[{value: "0", label: t("manage.content.page.visibilityPublic")}, {value: "1", label: t("manage.content.page.visibilityParticipants")}, {value: "2", label: t("manage.content.page.visibilityModerators")}]} onValueChange={value => {const visibility = Number(value) as 0 | 1 | 2; change({...draft, Visibility: visibility, Navigation: visibility === 2 ? 0 : draft.Navigation});}} /></div>
            <div className="event-manage-field"><FieldLabel label={t("manage.content.page.menu")} required help={t("manage.content.page.menuHelp")} /><EventSelect ariaLabel={t("manage.content.page.menuLabel")} value={draft.Visibility === 2 || draft.Navigation === 0 ? "0" : "1"} disabled={!canManage || (isNew && !!busy) || draft.Visibility === 2} options={[{value: "1", label: t("manage.content.page.menuShow")}, {value: "0", label: t("manage.content.page.menuHide")}]} onValueChange={value => change({...draft, Navigation: value === "1" ? 1 : 0})} /></div>
            <div className="event-manage-field"><FieldLabel label={t("manage.content.page.after")} required={draft.Navigation !== 0 && draft.Visibility !== 2} help={t("manage.content.page.afterHelp")} /><EventSelect ariaLabel={t("manage.content.page.afterLabel")} value={shownPlacement} disabled={!canManage || (isNew && !!busy) || draft.Navigation === 0 || draft.Visibility === 2} options={[{value: "first", label: t("manage.content.page.afterFirst")}, {value: "challenges", label: t("manage.content.page.afterChallenges")}, ...existingPages.filter(item => item.ID !== page.data?.ID).map(item => ({value: item.ID, label: t("manage.content.page.afterPage", {title: item.Title}), disabled: item.Navigation === 0 || !item.PublishedAt, disabledReason: !item.PublishedAt ? t("manage.content.page.notPublished") : item.Visibility === 2 ? t("manage.content.page.moderatorsOnly") : item.Navigation === 0 ? t("manage.content.page.notInMenu") : undefined}))]} onValueChange={value => change({...draft, NavigationAfter: value})} /></div>
        </div>}
    </div>;

    return <div className="event-manage-content">
        <header className="event-manage-heading"><div><h1>{isNew ? t("manage.content.page.new") : draft.Title}</h1><p>{t("manage.content.page.lead")}</p></div><div className="event-manage-heading__actions">{page.data && published ? <EventTooltip content={t("manage.content.page.openTip")}>{tipID => <Link className="ib-btn event-manage-icon-action" href={`/${page.data.Slug}`} target="_blank" aria-label={t("manage.content.page.open")} aria-describedby={tipID}><ArrowUpRight size={17} /></Link>}</EventTooltip> : <EventTooltip content={t("manage.content.page.openDisabledTip")}>{tipID => <button className="ib-btn event-manage-icon-action" type="button" aria-label={t("manage.content.page.open")} aria-describedby={tipID} disabled><ArrowUpRight size={17} /></button>}</EventTooltip>}{!isNew && canManage && <EventTooltip content={t("manage.content.page.deleteTip")}>{tipID => <button className="ib-btn ib-btn--danger event-manage-icon-action" type="button" aria-label={t("manage.content.page.delete")} aria-describedby={tipID} disabled={!!busy} onClick={() => setDeleteOpen(true)}><Trash2 size={17} /></button>}</EventTooltip>}</div></header>
        <DraftBar state={{dirty, hasDraft: !!page.data?.Draft, published}} busy={busy} canManage={canManage} invalid={!!validation && (!isNew || attempted)}
            onSave={() => void save()} onPublish={() => void publish()} onRevertLocal={() => setEdited(null)} onDiscardDraft={discardDraft} />
        <BlockStackEditor editorKey={`${eventID}:${key}`} eventID={eventID} coverImage={event.PreviewPicture ?? ""} document={draft.Document} catalog={catalog} values={values} validation={documentError}
            canEdit={canManage} pageVisibility={draft.Visibility} previewTitle={draft.Title || t("manage.content.page.new")} before={settings} onChange={changeDocument} />
        <ConfirmDialog open={deleteOpen} onCancel={() => {if (!busy) {setDeleteOpen(false); setDeleteError("");}}} tone="danger" busy={!!busy} busyLabel={t("common.busy.deleting")} error={deleteError || undefined}
            title={t("manage.content.page.deleteTitle", {title: page.data?.Title ?? ""})} description={t("manage.content.page.deleteBody")}
            cancelLabel={t("manage.content.page.keep")} confirmLabel={t("manage.content.page.delete")} onConfirm={() => void remove()} />
    </div>;
}
