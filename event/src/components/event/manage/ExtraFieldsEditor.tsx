"use client";

import {CancelChanges} from "@ui/page/CancelChanges";
import {eventRunning} from "./tasksClosing";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Plus} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {FormCard} from "@ui/page/FormPage";
import {emptyRichText} from "@/components/event/content/richTextState";
import {toast} from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {getManageParticipantForm, putManageParticipantForm, type FormBlock, type ParticipantFormInput} from "@/api/manageParticipantForm";
import {getManageTeamFields, putManageTeamFields} from "@/api/manageTeamFields";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {useManager} from "@/components/event/manage/ManagerShell";
import {createFormField, duplicateBlock, isFormField, participantFormProblems, removeBlock} from "@/components/event/manage/participantFormEditor";
import {FormBlockCard, type FieldsScope} from "@/components/event/manage/FormBlockCard";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {sameValue} from "./notifications/notificationModel";
import {EmptyState} from "@/components/ui/EmptyState";
import {Sortable} from "@/components/ui/Sortable";
import {moveItem} from "@/components/ui/sortableOrder";
import {EventButton} from "@/components/ui/EventButton";
import "@/components/event/manage/splitPage.css";
import "@/components/event/manage/fieldsTab.css";
import {PageAction} from "@/components/event/manage/PageLine";
import {useQuestionErrors} from "@/components/event/manage/useQuestionErrors";
import {useRevealFirstError} from "@/components/event/manage/useRevealFirstError";
import {RequiredFieldsPolicyDialog} from "@/components/event/manage/RequiredFieldsPolicyDialog";
import {policyQuestion, type PolicyChoice} from "@/components/event/manage/requiredFieldsPolicy";

const emptyForm: ParticipantFormInput = {Enabled: false, Required: false, Document: {blocks: []}};

export function ExtraFieldsEditor({scope}: {scope: FieldsScope}) {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const draftKey = `${eventID}:${scope}`;
    const queryKey = [scope === "team" ? "event-management-team-fields" : "event-management-participant-form", eventID];
    const query = useQuery({queryKey, queryFn: () => scope === "team" ? getManageTeamFields(eventID) : getManageParticipantForm(eventID), refetchOnWindowFocus: false});
    const [edited, setEdited] = useSessionDraftState<Record<string, ParticipantFormInput>>(`extra-fields-${scope}`, {});
    const [selected, setSelected] = useState<Record<string, string | null>>({});
    const [saving, setSaving] = useState(false);
    // Open cards by block id (per form), so moving a card keeps its state.
    // While a card is dragged every card renders collapsed; the set is kept.
    const [openBlocks, setOpenBlocks] = useState<{key: string; ids: string[]}>({key: draftKey, ids: []});
    const [dragging, setDragging] = useState(false);
    const [askPolicy, setAskPolicy] = useState(false);
    const checks = useQuestionErrors(draftKey);
    const root = useRef<HTMLDivElement>(null);
    const reveal = useRevealFirstError(root);
    const saved: ParticipantFormInput = query.data ? {Enabled: query.data.Enabled, Required: query.data.Required, Document: query.data.Document} : emptyForm;
    const draft = edited[draftKey] ?? saved;
    const blocks = draft.Document.blocks;
    const selectedID = blocks.some(block => block.id === selected[draftKey]) ? selected[draftKey] : null;
    const dirty = !sameValue(draft, saved);
    const problems = participantFormProblems(draft.Document);
    useDraftDirty(`extra-fields-${scope}`, query.isSuccess || query.data !== undefined ? dirty : undefined);
    const validation = problems[0]?.message ?? null;
    const openIDs = openBlocks.key === draftKey ? openBlocks.ids : [];
    function change(next: ParticipantFormInput) { setEdited(current => ({...current, [draftKey]: next})); }
    function discard() { setEdited(current => {const next = {...current}; delete next[draftKey]; return next;}); }
    function setBlocks(next: FormBlock[]) { change({...draft, Document: {blocks: next}}); }
    function setOpen(blockIDs: string[]) { setOpenBlocks({key: draftKey, ids: blockIDs}); }
    function setBlockOpen(blockID: string, open: boolean) {
        const ids = openIDs.filter(id => id !== blockID);
        setOpen(open ? [...ids, blockID] : ids);
    }
    function add(block: FormBlock) { change({...draft, Document: {blocks: [...blocks, block]}}); setSelected(current => ({...current, [draftKey]: block.id})); setBlockOpen(block.id, true); }
    function duplicate(index: number) {
        const result = duplicateBlock(blocks, index);
        if (!result) return;
        setBlocks(result.blocks);
        setSelected(current => ({...current, [draftKey]: result.copy.id}));
        setBlockOpen(result.copy.id, true);
    }
    function remove(index: number) { setBlocks(removeBlock(blocks, index)); }
    // A new required field while answers exist: ask what to do with them first.
    const newRequired = policyQuestion(query.data, draft);
    // A refused save opens the first block with a mistake and goes to it.
    function save() {
        if (!canManage || saving || !dirty) return;
        if (validation) {
            checks.press();
            const bad = blocks[problems[0].index];
            if (bad) setBlockOpen(bad.id, true);
            reveal();
            return;
        }
        if (newRequired.length > 0) {setAskPolicy(true); return;}
        void submit(undefined);
    }
    async function submit(choice: PolicyChoice | undefined) {
        if (!canManage || saving || !dirty || validation) return;
        setSaving(true);
        try {
            const input = choice ? {...draft, ...choice} : draft;
            const result = scope === "team" ? await putManageTeamFields(eventID, input) : await putManageParticipantForm(eventID, input);
            queryClient.setQueryData(queryKey, result);
            setEdited(current => {if (current[draftKey] !== draft) return current; const next = {...current}; delete next[draftKey]; return next;});
            setAskPolicy(false);
            toast.success(scope === "team" ? t("manage.fields.savedTeam") : t("manage.fields.savedParticipant"));
        } catch (failure) {
            if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {discard(); void query.refetch();});
            else toastFailure(failure, t("manage.fields.saveFailed"));
        }
        finally {setSaving(false);}
    }

    if (query.isPending) return <FormCard title={t("manage.fields.list")}><EventLoading event={event} label={t("manage.fields.loading")} compact /></FormCard>;
    if (query.isError) return <FormCard title={t("manage.fields.list")}><EventLoadError compact message={t("manage.fields.loadFailed")} error={query.error} onRetry={() => void query.refetch()} /></FormCard>;

    const addBlock = [
        {label: t("manage.fields.editor.addField"), make: () => createFormField()},
        {label: t("manage.fields.block.section"), make: (): FormBlock => ({id: `section-${crypto.randomUUID()}`, type: "section", label: ""})},
        {label: t("manage.fields.block.text"), make: (): FormBlock => ({id: `text-${crypto.randomUUID()}`, type: "text", richText: emptyRichText()})},
        {label: t("manage.fields.block.divider"), make: (): FormBlock => ({id: `divider-${crypto.randomUUID()}`, type: "divider"})},
    ];
    return <div ref={root} className="fields-tab">
        <PageAction>
            <CancelChanges dirty={dirty} disabled={saving} onCancel={discard} />
            {canManage && <DropdownMenu.Root>
                <DropdownMenu.Trigger className="ib-btn" type="button"><Plus size={16} aria-hidden="true" />{t("manage.fields.addOne")}</DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                    {addBlock.map(item => <DropdownMenu.Item key={item.label} className="ib-listbox__opt" onSelect={() => add(item.make())}>{item.label}</DropdownMenu.Item>)}
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>}
            {canManage && <EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="button" disabled={saving} onClick={save} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>}
        </PageAction>
        <div className="fields-tab__switches event-manage-switches">
            <div className="event-manage-switches__row"><EventSwitch checked={draft.Enabled} onCheckedChange={checked => change({...draft, Enabled: checked, Required: checked && draft.Required})} disabled={!canManage} label={t("manage.fields.show")} /><ManageFieldHelp title={t("manage.fields.show")} help={scope === "team" ? t("manage.fields.enabledHelpTeam") : t("manage.fields.enabledHelpParticipant")} /></div>
            <div className="event-manage-switches__row"><EventSwitch checked={draft.Required} onCheckedChange={checked => change({...draft, Required: checked})} disabled={!canManage || !draft.Enabled} label={t("manage.fields.requireFill")} /><ManageFieldHelp title={t("manage.fields.requireFill")} help={scope === "team" ? t("manage.fields.requiredHelpTeam") : t("manage.fields.requiredHelpParticipant")} /></div>
        </div>
        {query.data?.RequireExisting && <div className="event-manage-notice" role="status">{t(`manage.fields.policy.active.${scope}${query.data.BlockSubmissions ? "Blocking" : ""}`)}</div>}
        {blocks.length === 0 && <div className="fields-tab__empty"><EmptyState picture="doc" message={t("manage.fields.editor.empty")} /></div>}
        <Sortable ids={blocks.map(block => block.id)} itemName={id => {const block = blocks.find(item => item.id === id); return block && isFormField(block) ? block.label.trim() || t("manage.fields.editor.untitledQuestion") : block?.type === "section" ? t("manage.fields.block.section") : block?.type === "text" ? t("manage.fields.block.text") : t("manage.fields.block.divider");}}
            onMove={(from, to) => {setBlocks(moveItem(blocks, from, to)); setSelected(current => ({...current, [draftKey]: blocks[from].id}));}} onDragStateChange={setDragging}>
            <div className="question-list">{blocks.map((block, index) => <FormBlockCard key={block.id} blocks={blocks} index={index} scope={scope} canEdit={canManage} disabled={!canManage} open={!dragging && openIDs.includes(block.id)} selected={selectedID === block.id}
                errors={checks.errorsFor(blocks, index)} onLeave={field => checks.leave(`${block.id}:${field}`)}
                onSelect={() => setSelected(current => ({...current, [draftKey]: block.id}))} onToggle={() => setBlockOpen(block.id, !openIDs.includes(block.id))}
                onChange={setBlocks} onMove={direction => setBlocks(moveItem(blocks, index, index + direction))} onDuplicate={() => duplicate(index)} onDelete={() => remove(index)} />)}</div>
        </Sortable>
        {askPolicy && <RequiredFieldsPolicyDialog running={eventRunning(event)} scope={scope} fields={newRequired} answered={query.data?.Answered ?? 0} busy={saving} onCancel={() => setAskPolicy(false)} onConfirm={choice => void submit(choice)} />}
    </div>;
}
