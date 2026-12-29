"use client";

import {useGateWords} from "./useGateWords";
import {useDraftAutosave} from "@ui/page/useDraftAutosave";
import {eventRunning} from "./tasksClosing";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useId, useLayoutEffect, useMemo, useRef, useState} from "react";
import {EmptyState} from "@/components/ui/EmptyState";
import {useDraftRouter as useRouter} from "@/components/event/manage/manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import toast from "react-hot-toast";
import {ApiErrorCode, errorDetailCode} from "@/api/apiErrors";
import {isVersionConflict} from "@/api/versionConflict";
import {failureText, toastConflict} from "@/components/ui/toastApiError";
import {createManagePage, deleteManagePage, discardManagePageDraft, editablePage, getManageConfig, getManageContent, getManageContentVariables, getManagePage, getManagePages, ManageApiError, type ManagePage, type ManagePageInput, publishManagePage, saveManagePageDraft} from "@/api/manage";
import type {ContentDocument} from "@/types/eventContent";
import {FieldLabel} from "./PageBlockEditor";
import {EventSelect} from "@/components/ui/EventSelect";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useManager} from "./ManagerShell";
import {EventLoading} from "../EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {validateLanding} from "./validatePageBlocks";
import {reservedPageSlugs} from "../content/pageSlugs";
import {beforeChallenges, comparePageOrder} from "../content/pageNavigationOrder";
import {BlockStackEditor, type BuilderSide} from "./BlockStackEditor";
import {DraftBar, PhoneDraftState} from "./DraftBar";
import {PageAction, PageName} from "./PageLine";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {useRevealFirstError} from "./useRevealFirstError";
import {sameValue} from "./notifications/notificationModel";
import {ManageFieldHelp} from "./ManageFieldLabel";
import {PanelGroup} from "./SidePanel";
import {PageAgreement, PageAgreementDraft, type AgreeState} from "./PageAgreement";
import {pageGateKey} from "./pageGate";
import {toastFailure} from "@/components/ui/toastApiError";
import {getPageGate, MAX_GATE_BUTTON, putPageGate, type AgreeAlign} from "@/api/managePageGates";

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
    const [edited, setEdited] = useSessionDraftState<{key: string; value: ManagePageInput; base?: string} | null>(`content-page-${key}`, null);
    // The moment of the page this editor wrote last; a new run of changes starts from the page as read.
    const written = useRef<string | undefined>(undefined);
    const latestEdit = useRef(edited);
    useLayoutEffect(() => {latestEdit.current = edited;}, [edited]);
    // A new page starts with its settings: without a name and an address there is nothing to keep.
    const [newGate, setNewGate] = useState<string[]>([]);
    const [newButton, setNewButton] = useState("");
    const [newAgreed, setNewAgreed] = useState("");
    // Which button the edited page shows: the one of the agreement field the organiser is in.
    const [agreeState, setAgreeState] = useState<AgreeState>("waiting");
    const [newAlign, setNewAlign] = useState<AgreeAlign>("left");
    // The same read as the block in the settings: the preview shows the agree button as participants will see it.
    const pageID = page.data?.ID;
    const gate = useQuery({queryKey: pageGateKey(eventID, pageID ?? ""), queryFn: () => getPageGate(eventID, pageID!), enabled: !!pageID, retry: false, refetchOnWindowFocus: false});
    const gateWords = useGateWords(eventID, pageID, canManage);
    const [side, setSide] = useState<BuilderSide>("page");
    const detailsID = useId();
    const [busy, setBusy] = useState<"save" | "publish" | "discard" | null>(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    // A new text of a page people agreed to: asked once, after it is published.
    const [askAgain, setAskAgain] = useState<string[] | null>(null);
    const [askBusy, setAskBusy] = useState(false);
    const [askError, setAskError] = useState("");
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

    // What a change is made against: kept with the typed text, so that it survives a reload of the tab.
    function baseOf(previous: {key: string; base?: string} | null) {
        if (previous?.key === key) return previous.base;
        written.current = undefined;
        return page.data?.UpdatedAt;
    }
    function change(next: ManagePageInput) {
        setEdited(previous => ({key, value: next, base: baseOf(previous)}));
    }
    function changeDocument(update: (document: ContentDocument) => ContentDocument) {
        setEdited(previous => {
            const current = previous?.key === key ? previous.value : saved;
            return {key, value: {...current, Document: update(current.Document)}, base: baseOf(previous)};
        });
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
        // Two refusals share the status: each says only what happened.
        const code = error instanceof ManageApiError ? errorDetailCode(error.code) : undefined;
        if (code === ApiErrorCode.PageExists) return t("manage.content.page.slugTaken");
        if (code === ApiErrorCode.PageModified) return t("manage.content.draft.conflict");
        return failureText(error, status === 400 ? t("manage.content.page.rejected") : status === 404 ? t("manage.content.page.gone") : t(fallbackKey));
    }
    function failure(error: unknown, fallbackKey: string) {
        if (isVersionConflict(error)) toastConflict(t("manage.content.draft.conflict"), () => {written.current = undefined; setEdited(null); void page.refetch();});
        else toast.error(failureMessage(error, fallbackKey));
    }

    // The draft of an existing page saves itself; a new one is made by «Зберегти». The address waits until its field is
    // left, so that a half-typed one never moves the editor.
    const [addressing, setAddressing] = useState(false);
    async function keepDraft() {
        const sent = edited;
        const result = await storeDraft();
        patchPages(result);
        setEdited(current => current?.value === draft ? null : current && {...current, base: result.UpdatedAt});
        const editorSlug = result.Draft?.Slug ?? result.Slug;
        if (editorSlug !== slug && latestEdit.current === sent) router.replace(`/manage/content/pages/${editorSlug}`);
    }
    const autosave = useDraftAutosave({
        body: JSON.stringify(payload()), dirty, valid: !validation, enabled: !isNew && !!page.data && canManage && !busy && !addressing,
        save: keepDraft,
        onError: error => {failure(error, "manage.content.page.saveFailed"); return !isVersionConflict(error);},
    });

    // Stores the draft; returns the stored page.
    async function storeDraft(): Promise<ManagePage> {
        const result = isNew ? await createManagePage(eventID, payload()) : dirty ? await saveManagePageDraft(eventID, page.data!.ID, payload(), written.current ?? edited?.base) : page.data!;
        written.current = result.UpdatedAt;
        // The agreement chosen for a new page is saved as soon as the page exists; a failure keeps the page.
        if (isNew && newGate.length && draft.Visibility !== 2) {
            try {await putPageGate(eventID, result.ID, newGate, false, newButton.trim() || undefined, newAlign, newAgreed.trim() || undefined);}
            catch (error) {toastFailure(error, t("manage.agreement.saveFailed"));}
            setNewGate([]);
            setNewButton("");
            setNewAgreed("");
            setNewAlign("left");
        }
        queryClient.setQueryData(["event-management-page", eventID, result.Draft?.Slug ?? result.Slug], result);
        if (!isNew) queryClient.setQueryData(["event-management-page", eventID, slug], result);
        return result;
    }

    // Pressing “Save” / “Publish” on an incomplete new page shows its errors and moves to the first one.
    function reveal() {
        setAttempted(true);
        setSide("page");
        revealFirstError();
    }

    async function save() {
        if (validation && isNew && canManage && dirty && !busy) {reveal(); return;}
        if (!canManage || validation || !dirty || busy) return;
        setBusy("save");
        try {
            const result = await storeDraft();
            patchPages(result);
            setEdited(current => current?.value === draft ? null : current && {...current, base: result.UpdatedAt});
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
            const result = await autosave.run(async () => publishManagePage(eventID, (await storeDraft()).ID));
            queryClient.setQueryData(["event-management-page", eventID, result.Slug], result);
            if (!isNew) queryClient.setQueryData(["event-management-page", eventID, slug], result);
            patchPages(result);
            setEdited(current => current?.value === draft ? null : current && {...current, base: result.UpdatedAt});
            toast.success(t("manage.content.page.published"));
            if (published) await askAboutAgreement(result.ID);
            if (result.Slug !== slug && (isNew || latestEdit.current === edited)) router.replace(`/manage/content/pages/${result.Slug}`);
        } catch (error) { failure(error, "manage.content.page.publishFailed"); } finally { setBusy(null); }
    }

    async function askAboutAgreement(pageID: string) {
        try {
            const gate = await queryClient.fetchQuery({queryKey: pageGateKey(eventID, pageID), queryFn: () => getPageGate(eventID, pageID), staleTime: 0, retry: false});
            if (gate.Blocks.length && gate.Confirmed > 0) {setAskError(""); setAskAgain(gate.Blocks);}
        } catch {/* the page is published; the agreement stays as it is */}
    }

    async function reconfirm() {
        if (!askAgain || !page.data) return;
        setAskBusy(true); setAskError("");
        try {
            await putPageGate(eventID, page.data.ID, askAgain, true);
            await queryClient.invalidateQueries({queryKey: pageGateKey(eventID, page.data.ID)});
            setAskAgain(null);
            toast.success(t("manage.agreement.asked"));
        } catch {setAskError(t("manage.agreement.saveFailed"));}
        finally {setAskBusy(false);}
    }

    // Runs from the confirm dialog: the error text stays inside it.
    async function discardDraft(): Promise<string | null> {
        if (!canManage || busy || !page.data) return null;
        setBusy("discard");
        try {
            await autosave.run(() => discardManagePageDraft(eventID, page.data!.ID));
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

    const asked = draft.Visibility !== 2 && (page.data ? !!gate.data?.Blocks.length : newGate.length > 0);
    const confirmButton = asked ? (page.data ? gateWords.shown.AgreeText : newButton).trim() || t("challenges.confirm") : undefined;

    const confirmAlign = page.data ? gateWords.shown.AgreeAlign : newAlign;

    const confirmAgreed = asked ? (page.data ? gateWords.shown.AgreedText : newAgreed).trim() || t("challenges.agreed") : undefined;

    // The words of the button are written on the button itself or in the settings; an existing page saves them by the
    // «Зберегти» of the agreement, a new one with the page.
    const words = (field: "AgreeText" | "AgreedText", fresh: string, setFresh: (value: string) => void) => !asked ? undefined : {
        max: MAX_GATE_BUTTON,
        value: page.data ? gateWords.shown[field] : fresh,
        onChange: (value: string) => page.data ? gateWords.change(field, value) : setFresh(value),
    };
    const confirmWords = words("AgreeText", newButton, setNewButton);
    const agreedWords = words("AgreedText", newAgreed, setNewAgreed);

    const settings = <div className="event-page-settings" role="group" aria-label={t("manage.content.page.settings")} ref={detailsRef}>
        <div className="event-page-settings__fields">
            <PanelGroup id="page" title={t("manage.content.page.groupPage")}>
                <div className="event-manage-field"><FieldLabel htmlFor={`${detailsID}-title`} label={t("manage.content.page.title")} required help={t("manage.content.page.titleHelp")} /><input id={`${detailsID}-title`} className={`event-manage-input${shownTitleError ? " is-invalid" : ""}`} aria-label={t("manage.content.page.title")} aria-invalid={!!shownTitleError} aria-describedby={shownTitleError ? `${detailsID}-title-error` : undefined} value={draft.Title} required disabled={!canManage || (isNew && !!busy)} onChange={e => change({...draft, Title: e.target.value})} onBlur={leave("title")} maxLength={255} />{shownTitleError && <p className="event-content-editor__field-error" id={`${detailsID}-title-error`} role="alert">{shownTitleError}</p>}</div>
                <div className="event-manage-field"><FieldLabel htmlFor={`${detailsID}-slug`} label={t("manage.content.page.slug")} required help={t("manage.content.page.slugHelp")} /><div className="event-manage-page-slug"><span>/</span><input id={`${detailsID}-slug`} className={`event-manage-input${shownSlugError ? " is-invalid" : ""}`} aria-label={t("manage.content.page.slugLabel")} aria-invalid={!!shownSlugError} aria-describedby={shownSlugError ? `${detailsID}-slug-error` : undefined} value={draft.Slug} required disabled={!canManage || (isNew && !!busy)} onChange={e => change({...draft, Slug: e.target.value.toLowerCase()})} onFocus={() => setAddressing(true)} onBlur={() => {setAddressing(false); leave("slug")();}} maxLength={128} /></div>{shownSlugError && <p className="event-content-editor__field-error" id={`${detailsID}-slug-error`} role="alert">{shownSlugError}</p>}</div>
                <div className="event-manage-field"><FieldLabel label={t("manage.content.page.access")} required help={t("manage.content.page.accessHelp")} /><EventSelect ariaLabel={t("manage.content.page.accessLabel")} value={String(draft.Visibility)} disabled={!canManage || (isNew && !!busy)} options={[{value: "0", label: t("manage.content.page.visibilityPublic")}, {value: "1", label: t("manage.content.page.visibilityParticipants")}, {value: "2", label: t("manage.content.page.visibilityModerators")}]} onValueChange={value => {const visibility = Number(value) as 0 | 1 | 2; change({...draft, Visibility: visibility, Navigation: visibility === 2 ? 0 : draft.Navigation});}} /></div>
            </PanelGroup>
            {page.data && draft.Visibility !== 2 ? <PageAgreement eventID={eventID} pageID={page.data.ID} words={gateWords} canManage={canManage} running={eventRunning(event)} empty={!page.data.PublishedAt || page.data.Document.blocks.length === 0} onWrite={() => setSide("block")} onState={setAgreeState} open={draft.Visibility === 0} />
                : <PageAgreementDraft blocks={newGate} canManage={canManage} running={eventRunning(event)} onChange={setNewGate} buttonText={newButton} onButtonText={setNewButton} agreedText={newAgreed} onAgreedText={setNewAgreed} onState={setAgreeState} open={draft.Visibility === 0} align={newAlign} onAlign={setNewAlign} note={draft.Visibility === 2 ? t("manage.agreement.moderatorsOnly") : undefined} />}
            <PanelGroup id="page-menu" title={t("manage.content.page.groupMenu")}>
                <div className="event-page-switch"><span>{t("manage.content.page.menuLabel")}</span><ManageFieldHelp title={t("manage.content.page.menuLabel")} help={t("manage.content.page.menuHelp")} /><EventSwitch ariaLabel={t("manage.content.page.menuLabel")} checked={draft.Visibility !== 2 && draft.Navigation !== 0} disabled={!canManage || (isNew && !!busy) || draft.Visibility === 2} onCheckedChange={shown => change({...draft, Navigation: shown ? 1 : 0})} /></div>
                {draft.Navigation !== 0 && draft.Visibility !== 2 && <div className="event-manage-field"><FieldLabel label={t("manage.content.page.after")} required help={t("manage.content.page.afterHelp")} /><EventSelect ariaLabel={t("manage.content.page.afterLabel")} value={shownPlacement} disabled={!canManage || (isNew && !!busy)} options={[{value: "first", label: t("manage.content.page.afterFirst")}, {value: "challenges", label: t("manage.content.page.afterChallenges")}, ...existingPages.filter(item => item.ID !== page.data?.ID).map(item => ({value: item.ID, label: t("manage.content.page.afterPage", {title: item.Title}), disabled: item.Navigation === 0 || !item.PublishedAt, disabledReason: !item.PublishedAt ? t("manage.content.page.notPublished") : item.Visibility === 2 ? t("manage.content.page.moderatorsOnly") : item.Navigation === 0 ? t("manage.content.page.notInMenu") : undefined}))]} onValueChange={value => change({...draft, NavigationAfter: value})} /></div>}
            </PanelGroup>
        </div>
        {!isNew && <PhoneDraftState state={{dirty, hasDraft: !!page.data?.Draft, published}} autosave={autosave.status} openHref={published ? `/${page.data!.Slug}` : undefined} onDelete={canManage ? () => setDeleteOpen(true) : undefined} />}
    </div>;
    return <div className="event-manage-content event-page-wide event-page-editor">
        <PageName own>{isNew ? t("manage.content.page.new") : draft.Title}</PageName>
        <PageAction><DraftBar state={{dirty, hasDraft: !!page.data?.Draft, published}} autosave={isNew ? undefined : autosave.status} busy={busy} canManage={canManage} invalid={!!validation && (!isNew || attempted)}
            openHref={page.data && published ? `/${page.data.Slug}` : undefined} onDelete={!isNew ? () => setDeleteOpen(true) : undefined}
            onSave={isNew ? () => void save() : undefined} onPublish={() => void publish()} onRevertLocal={() => setEdited(null)} onDiscardDraft={discardDraft} /></PageAction>
        <BlockStackEditor editorKey={`${eventID}:${key}`} eventID={eventID} coverImage={event.PreviewPicture ?? ""} document={draft.Document} catalog={catalog} values={values} validation={documentError}
            canEdit={canManage} pageSettings={settings} confirmButton={confirmButton} confirmWords={confirmWords} confirmAgreed={confirmAgreed} agreedWords={agreedWords} confirmState={agreeState} confirmAlign={confirmAlign} side={side} onSideChange={setSide} pageVisibility={draft.Visibility} previewTitle={draft.Title || t("manage.content.page.new")} onChange={changeDocument} />
        <ConfirmDialog open={deleteOpen} onCancel={() => {if (!busy) {setDeleteOpen(false); setDeleteError("");}}} tone="danger" busy={!!busy} busyLabel={t("common.busy.deleting")} error={deleteError || undefined}
            title={t("manage.content.page.deleteTitle")} subject={page.data?.Title || undefined} description={t("manage.content.page.deleteBody")}
            cancelLabel={t("manage.content.page.keep")} confirmLabel={t("manage.content.page.delete")} onConfirm={() => void remove()} />
        <ConfirmDialog open={askAgain !== null} onCancel={() => {if (!askBusy) setAskAgain(null);}} title={t("manage.agreement.publishTitle")} description={t("manage.agreement.againBody")}
            cancelLabel={t("manage.agreement.keep")} confirmLabel={t("manage.agreement.again")} busyLabel={t("common.busy.saving")} busy={askBusy} error={askError || undefined} onConfirm={() => void reconfirm()} />
    </div>;
}
