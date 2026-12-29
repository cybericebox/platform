"use client";

import {CancelChanges} from "@ui/page/CancelChanges";
import {useT} from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useRef, useState, type FocusEvent} from "react";
import {ChevronLeft, Plus} from "lucide-react";
import {PageMenu} from "@ui/page/PageMenu";
import {FormsList} from "@/components/event/manage/forms/FormsList";
import {toast} from "react-hot-toast";
import {usePathname, useRouter, useSearchParams} from "next/navigation";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {createManageGenericForm, deleteManageGenericForm, getManageGenericForms, updateManageGenericForm, type ManageGenericFormInput} from "@/api/manageFormResponses";
import {requirementStates, type RequirementState} from "@/api/requirements";
import {isVersionConflict} from "@/api/versionConflict";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {AddBlock, FormBlocks} from "@/components/event/manage/forms/FormBlocks";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTabs, manageTabID, manageTabPanelID} from "@/components/event/manage/ManageTabs";
import {sameValue} from "@/components/event/manage/notifications/notificationModel";
import {PageAction, PageTabs, PageName} from "@/components/event/manage/PageLine";
import {createFormField, formBlockErrors, isFormField, participantFormProblems} from "@/components/event/manage/participantFormEditor";
import {FormRequirements} from "@/components/event/manage/requirements/FormRequirements";
import {useLinkedItem} from "@/components/event/manage/useLinkedForm";
import {useRevealFirstError} from "@/components/event/manage/useRevealFirstError";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {apiErrorText} from "@/api/apiErrors";
import {deleteItems} from "@/components/event/manage/forms/formMenu";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {EmptyState} from "@/components/ui/EmptyState";
import "@/components/event/manage/forms/forms.css";
import "@/components/event/manage/fieldsTab.css";

const emptyForm: ManageGenericFormInput = {Title: "", Enabled: true, Required: false, Document: {blocks: []}};

// «Форми»: the table of the event's forms; a form opens as an editor: its name, its questions, its conditions, the
// answers. The tabs and «Зберегти» stand in the line of the page.
function SurveysPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const query = useQuery({queryKey: ["event-management-generic-forms", eventID], queryFn: () => getManageGenericForms(eventID), refetchOnWindowFocus: false});
    const [picked, setFormID] = useSessionDraftState("survey-selection", "", {dirty: () => false});
    // "" = the table of forms; an editor only for the form that was asked for, or a new one.
    const formID = picked === "new" || query.data?.some(item => item.ID === picked) ? picked : "";
    const [drafts, setDrafts] = useSessionDraftState<Record<string, ManageGenericFormInput>>("survey-forms", {});
    // A new form starts with one question, open.
    const [blank] = useState<ManageGenericFormInput>(() => ({...emptyForm, Document: {blocks: [createFormField()]}}));
    const [openBlock, setOpenBlock] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [removing, setRemoving] = useState<number | null>(null);
    const form = query.data?.find(item => item.ID === formID);
    // The form whose deletion is being asked about.
    const [deletingID, setDeletingID] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    const doomed = query.data?.find(item => item.ID === deletingID);
    function askDelete(id: string) {setDeleteError(""); setDeletingID(id);}
    async function deleteForm(id: string) {
        setDeleting(true);
        setDeleteError("");
        try {
            await deleteManageGenericForm(eventID, id);
            setDrafts(current => {const next = {...current}; delete next[id]; return next;});
            setFormID(current => current === id ? "" : current);
            queryClient.setQueryData(["event-management-generic-forms", eventID], (current: typeof query.data) => current?.filter(item => item.ID !== id));
            setDeletingID(null);
            toast.success(t("manage.surveys.delete.done"));
        } catch (failure) {
            setDeleteError(apiErrorText(failure, t("manage.surveys.delete.failed")));
            // Somebody may have answered meanwhile: the list says what may still be done.
            void query.refetch();
        } finally {setDeleting(false);}
    }
    // A link names the form (?form=): it is chosen once, when the list is in; a later choice of another form stays the user's.
    const formParam = searchParams?.get("form");
    useLinkedItem(formParam, query.data, setFormID);
    // The tab lives in the address (?tab=answers&state=submitted), so a state can be linked to.
    const tabParam = searchParams?.get("tab");
    const tab: "questions" | "rules" | "answers" = form && (tabParam === "rules" || tabParam === "answers") ? tabParam : "questions";
    const stateParam = searchParams?.get("state");
    const answerState = requirementStates.find(item => item === stateParam) as RequirementState | undefined;
    function openTab(next: typeof tab) {
        const params = new URLSearchParams(searchParams?.toString() ?? "");
        if (next === "questions") params.delete("tab"); else params.set("tab", next);
        params.delete("state");
        router.replace(params.size ? `${pathname}?${params}` : pathname, {scroll: false});
    }
    const saved: ManageGenericFormInput = form ? {Title: form.Title, Enabled: form.Enabled, Required: form.Required, Document: form.Document} : blank;
    const draft = drafts[formID] ?? saved;
    const blocks = draft.Document.blocks;
    const dirty = !sameValue(draft, saved);
    useDraftDirty("survey-forms", query.data ? Object.entries(drafts).some(([id, value]) => {const original = query.data?.find(item => item.ID === id); const saved = original ? {Title: original.Title, Enabled: original.Enabled, Required: original.Required, Document: original.Document} : blank; return !sameValue(value, saved);}) : undefined);
    // No error before the person has left the field or pressed save (both are remembered per form).
    const [pressed, setPressed] = useState<string | null>(null);
    const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
    const root = useRef<HTMLDivElement>(null);
    const reveal = useRevealFirstError(root);
    const tried = pressed === formID;
    const left = (field: string) => tried || touched.has(`${formID}:${field}`);
    const leave = (field: string) => (event: FocusEvent<HTMLElement>) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        const key = `${formID}:${field}`;
        setTouched(current => current.has(key) ? current : new Set(current).add(key));
    };
    const titleError = !draft.Title.trim() ? t("manage.surveys.validation.title") : "";
    const questionsError = !blocks.some(isFormField) ? t("manage.surveys.validation.question") : "";
    const problems = participantFormProblems(draft.Document);
    const validation = titleError || questionsError || problems[0]?.message;
    const errorsFor = (index: number): Record<string, string | undefined> => Object.fromEntries(Object.entries(formBlockErrors(blocks, index)).filter(([field]) => left(`${blocks[index].id}:${field}`)));
    const open = openBlock && blocks.some(block => block.id === openBlock) ? openBlock : null;

    function change(value: ManageGenericFormInput) {setDrafts(current => ({...current, [formID]: value}));}
    const setBlocks = (next: typeof blocks) => change({...draft, Document: {blocks: next}});
    function choose(id: string) {setFormID(id); setOpenBlock(id === "new" ? (drafts.new ?? blank).Document.blocks[0]?.id ?? null : null);}
    function remove(index: number) {
        const removed = blocks[index];
        setBlocks(blocks.filter((_, position) => position !== index).map(block => isFormField(block) && isFormField(removed) && block.condition?.fieldKey === removed.key ? {...block, condition: undefined} : block));
    }
    // Removing a sensitive question deletes its answers and files too: that is asked first.
    function askRemove(index: number) {
        const block = blocks[index];
        if (form && block && isFormField(block) && block.sensitive) setRemoving(index); else remove(index);
    }
    // Giving the changes up also gives up what was said about them.
    function discard() {
        setDrafts(current => {const next = {...current}; delete next[formID]; return next;});
        setPressed(null);
        setTouched(current => new Set([...current].filter(key => !key.startsWith(`${formID}:`))));
    }
    // A refused save opens the first block with a mistake and goes to it.
    function submit() {
        if (!validation) {void save(); return;}
        setPressed(formID);
        const bad = blocks.find((_, index) => Object.values(formBlockErrors(blocks, index)).some(Boolean));
        if (bad) setOpenBlock(bad.id);
        openTab("questions");
        reveal();
    }
    async function save() {
        if (!canManage || saving || !dirty || validation) return;
        setSaving(true);
        try {
            const result = form ? await updateManageGenericForm(eventID, form.ID, draft) : await createManageGenericForm(eventID, draft);
            queryClient.setQueryData(["event-management-generic-forms", eventID], (current: typeof query.data) => form ? current?.map(item => item.ID === form.ID ? result : item) : [...(current ?? []), result]);
            const sentID = formID;
            setDrafts(current => {if (current[sentID] !== draft) return current; const next = {...current}; delete next[sentID]; return next;});
            setFormID(current => current === sentID ? result.ID : current);
            toast.success(form ? t("manage.surveys.updated") : t("manage.surveys.created"));
        } catch (failure) {
            if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setDrafts(current => {const next = {...current}; delete next[formID]; return next;}); void query.refetch();});
            else toastFailure(failure, t("manage.surveys.saveFailed"));
        }
        finally {setSaving(false);}
    }

    if (query.isPending) return <EventLoading event={event} label={t("manage.surveys.loading")} />;
    if (query.isError) return <EventLoadError message={t("manage.surveys.loadFailed")} error={query.error} onRetry={() => void query.refetch()} />;

    const save_ = canManage && tab !== "answers";
    const toggle = (label: string, help: string, checked: boolean, disabled: boolean, onChange: (value: boolean) => void) => <div className="forms-switch">
        <EventSwitch className="event-manage-form__switch" checked={checked} onCheckedChange={onChange} disabled={disabled} label={label} />
        <ManageFieldHelp title={label} help={help} />
    </div>;
    const create = canManage && <button className="ib-btn ib-btn--primary" type="button" onClick={() => choose("new")}><Plus size={16} aria-hidden="true" />{t("manage.surveys.createSurvey")}</button>;
    const confirmDelete = <ConfirmDialog open={!!doomed} tone="danger" busy={deleting} busyLabel={t("common.busy.deleting")} error={deleteError || undefined} onCancel={() => setDeletingID(null)}
        title={t("manage.surveys.delete.title")} description={t("manage.surveys.delete.body", {name: doomed?.Title ?? ""})} confirmLabel={t("manage.surveys.delete.action")} onConfirm={() => {if (doomed) void deleteForm(doomed.ID);}} />;
    // The head always stands; with no form yet the card of the table shows what will be there.
    if (!formID) return <div className="event-manage-settings forms-index ib-index event-table-bleed">
        <PageName>{t("manage.nav.surveys")}</PageName>
        {create && <PageAction>{create}</PageAction>}
        <FormsList forms={query.data} onOpen={choose} onDelete={canManage ? askDelete : undefined} />
        {confirmDelete}
    </div>;

    const back = (place: "name" | "line") => <button type="button" className={`ib-icon-btn forms-back forms-back--${place}`} aria-label={t("manage.nav.surveys")} onClick={() => choose("")}><ChevronLeft size={18} aria-hidden="true" /></button>;
    const name = form ? form.Title : t("manage.surveys.new");
    return <div ref={root} className="event-manage-content forms-page">
        <PageName own back={back("name")}>{name}</PageName>
        <PageTabs><div className={form ? "forms-nav" : "forms-nav forms-nav--new"}>
            {back("line")}
            {form && <ManageTabs idPrefix="survey" label={t("manage.requirements.tabs")} value={tab} onChange={openTab} tabs={[{value: "questions", label: t("manage.requirements.tab.questions")}, {value: "rules", label: t("manage.requirements.tab.rules")}, {value: "answers", label: t("manage.requirements.tab.answers")}]} />}
        </div></PageTabs>
        {canManage && <PageAction>
            {tab === "questions" && <AddBlock onAdd={block => {setBlocks([...blocks, block]); setOpenBlock(block.id);}} />}
            {save_ && <CancelChanges dirty={dirty} disabled={saving} onCancel={discard} />}
            {save_ && <EventButton saveDirty={!form || dirty} className="ib-btn ib-btn--primary" type="button" disabled={saving} onClick={submit} busy={saving} busyLabel={t("common.busy.saving")}>{form ? t("common.save") : t("manage.surveys.createSurvey")}</EventButton>}
            {!!form && <PageMenu label={t("manage.shell.pageActions")} items={[
                ...deleteItems(form, () => askDelete(form.ID)),
            ]} />}
        </PageAction>}
        <div role={form ? "tabpanel" : undefined} id={form ? manageTabPanelID("survey") : undefined} aria-labelledby={form ? manageTabID("survey", tab) : undefined} className={`forms-main forms-main--${tab}`}>
            {tab === "questions" && <>
                <div className="forms-head">
                    <label className="event-manage-field forms-head__title"><span>{t("manage.surveys.title")}<span className="event-field-required">*</span></span><input aria-invalid={left("title") && !!titleError || undefined} aria-describedby={left("title") && titleError ? "survey-title-error" : undefined} onBlur={leave("title")} className="event-manage-input" value={draft.Title} onChange={e => change({...draft, Title: e.target.value})} disabled={!canManage} placeholder={t("manage.surveys.titlePlaceholder")} />{left("title") && titleError && <span id="survey-title-error" className="event-manage-validation" role="alert">{titleError}</span>}</label>
                    <div className="forms-switches">
                        {toggle(t("manage.surveys.enabled"), t("manage.surveys.showHelp"), draft.Enabled, !canManage, checked => change({...draft, Enabled: checked, Required: checked && draft.Required}))}
                        {toggle(t("manage.surveys.required"), t("manage.surveys.requiredHelp"), draft.Required, !canManage || !draft.Enabled, checked => change({...draft, Required: checked}))}
                    </div>
                </div>
                {blocks.length === 0 && <div className="fields-tab__empty"><EmptyState picture="doc" message={t("manage.surveys.noBlocks")} /></div>}
                <FormBlocks blocks={blocks} open={open} disabled={!canManage} onOpen={setOpenBlock} onChange={setBlocks} onRemove={askRemove} wiring={{errors: errorsFor, leave: (id, field) => leave(`${id}:${field}`)}} />
                {tried && questionsError && <p className="event-manage-validation" role="alert">{questionsError}</p>}
            </>}
            {form && tab === "rules" && <div className="forms-panel"><FormRequirements event={event} formID={form.ID} canManage={canManage} tab="rules" /></div>}
            {form && tab === "answers" && <div className="forms-panel"><FormRequirements event={event} formID={form.ID} canManage={canManage} tab="answers" initialState={answerState} /></div>}
        </div>
        <ConfirmDialog open={removing !== null} tone="danger" busy={false} busyLabel={t("common.busy.deleting")} onCancel={() => setRemoving(null)} title={t("manage.fields.sensitive.removeTitle")} description={t("manage.fields.sensitive.removeBody")}
            confirmLabel={t("manage.fields.sensitive.removeConfirm")} onConfirm={() => {if (removing !== null) remove(removing); setRemoving(null);}} />
        {confirmDelete}
    </div>;
}

export default function Page() {
    return <SurveysPage />;
}
