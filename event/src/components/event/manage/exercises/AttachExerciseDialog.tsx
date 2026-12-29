"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {useSessionDraftState} from "../manualDraft";
import Link from "next/link";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useQuery} from "@tanstack/react-query";
import {Eye} from "lucide-react";
import {toast} from "react-hot-toast";
import {
    attachEventExercise, getModuleReading, getPublishedExerciseChoices, getPublishedExercisePreview,
    type AttachedFilter, type CatalogDifficulty, type InfrastructureFilter, type PublishedExerciseChoice, type SuitabilityFilter,
} from "@/api/manageChallenges";
import {DialogModal} from "@/components/event/DialogModal";
import {EventSelect} from "@/components/ui/EventSelect";
import {t, tPlural} from "@/i18n/t";
import {attachmentActionError} from "./attachmentModel";
import {isNotEnoughReserved} from "../resources/resourcesModel";
import {ManageApiError} from "@/api/manage";
import {InfrastructureIcon} from "./InfrastructureIcon";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventLoading} from "@/components/event/EventLoading";
import {EventButton} from "@/components/ui/EventButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {CatalogTagSelect} from "./CatalogTagSelect";
import {EventMultiSelect} from "@/components/ui/EventMultiSelect";
import {ResourcesLine} from "./ResourceMarks";
import {AverageDifficulty} from "./CatalogStats";
import {CatalogBadges} from "./CatalogBadges";
import {TaskPreviewDialog} from "./TaskPreviewDialog";
import {moduleDifficultyKey, taskDifficultyKey} from "@ui/difficulty/difficulty";

const infrastructureFilters: InfrastructureFilter[] = ["all", "yes", "no"];
const attachedFilters: AttachedFilter[] = ["all", "no", "yes"];
const suitabilityFilters: SuitabilityFilter[] = ["all", "competition", "not_for_events"];
// The catalog's levels in order, then sets without a difficulty.
const difficultyFilters: CatalogDifficulty[] = ["elementary", "easy", "medium", "hard", "expert", "none"];

const difficulties = new Set(["elementary", "easy", "medium", "hard", "expert"]);

// A filter that narrows nothing is named by its subject; in its list the same choice reads «All». A chosen value
// reads «Subject: value».
function filterOption(choices: string, name: string, value: string) {
    const subject = t(`manage.exercises.attachDialog.name.${name}`);
    return value === "all"
        ? {value, label: t("manage.exercises.attachDialog.all"), triggerContent: subject}
        : {value, label: t(`manage.exercises.attachDialog.${choices}.${value}`), triggerContent: t("manage.exercises.attachDialog.chosen", {name: subject, value: t(`manage.exercises.attachDialog.short.${choices}.${value}`)})};
}

function difficultyLabel(value: string): string {
    return difficulties.has(value) ? t(taskDifficultyKey(value)) : value;
}

type AttachDraft = {selected: PublishedExerciseChoice[]; variant: number; variantMode: 0 | 1};
type AttachFailure = {id: string; name: string; message: string};
const emptyDraft: AttachDraft = {selected: [], variant: 0, variantMode: 0};

// The window that reads a module before it is added: its tasks, per variant.
function CatalogPreview({eventID, choice, onClose}: {eventID: string; choice: PublishedExerciseChoice; onClose: () => void}) {
    const t = useT()
    const [variant, setVariant] = useState(0);
    const preview = useQuery({
        queryKey: ["event-exercise-preview", eventID, choice.PublishedVersionID, variant],
        queryFn: () => getPublishedExercisePreview(eventID, choice.PublishedVersionID, variant),
        refetchOnWindowFocus: false, placeholderData: previous => previous,
    });
    const variants = preview.data?.VariantCount ?? 1;
    // The text is a read of its own, with the access of the catalogue: without it the window still names the tasks.
    const reading = useQuery({
        queryKey: ["module-reading", choice.ID, choice.PublishedVersionID, variant],
        queryFn: () => getModuleReading(choice.ID, choice.PublishedVersionID, variant),
        retry: false, refetchOnWindowFocus: false, placeholderData: previous => previous,
    });
    const closed = reading.error instanceof ManageApiError && reading.error.status === 403;
    return <TaskPreviewDialog title={choice.Name} description={choice.Description || undefined} onClose={onClose}
        tools={preview.isPending || reading.isLoading ? <EventLoading compact />
            : preview.isError ? <EventLoadError compact message={t("manage.exercises.attachDialog.previewFailed")} error={preview.error} onRetry={() => void preview.refetch()} />
            : <>
                {variants > 1 && <EventSelect ariaLabel={t("manage.exercises.attachDialog.previewVariant")} value={String(variant)} options={Array.from({length: variants}, (_, index) => ({value: String(index), label: t("manage.exercises.attachDialog.variant", {number: index + 1})}))} onValueChange={value => setVariant(Number(value))} />}
                {closed ? <p className="event-manage-notice">{t("manage.exercises.attachDialog.textClosed")}</p>
                    : reading.isError && <EventLoadError compact message={t("manage.exercises.attachDialog.textFailed")} error={reading.error} onRetry={() => void reading.refetch()} />}
            </>}
        tasks={(preview.data?.Tasks ?? []).map((task, index) => {
            const read = reading.data?.Tasks[index];
            return {key: `${index}-${task.Name}`, name: task.Name, heading: true,
                facts: [difficultyLabel(task.Difficulty), task.HintCount > 0 ? tPlural("manage.exercises.attachDialog.hints", task.HintCount) : ""].filter(Boolean),
                text: read?.Description, texts: read?.Texts, placeholders: read?.Placeholders, options: read ? [...read.Options, ...read.Left, ...read.Right] : [], files: read?.Files};
        })} />;
}

// Catalog picker: own event exercises first, a checkbox on every card. One
// picked set keeps the preview per variant and the variant mode; several are
// attached one request at a time with a variant per team. The selection lives
// outside the list, so it survives search and filter changes.
// Without event infrastructure, sets that need it are listed but disabled
// (the filter starts at “Without”). Sets with a subtask the laboratory checks are
// never attachable; picking ones with answers other than a flag asks once before adding.
export function AttachExerciseDialog({eventID, infrastructureAllowed, published = false, categories = true, open, onClose, onAttached, onPick, taken = []}: {
    eventID: string; infrastructureAllowed: boolean; published?: boolean; categories?: boolean; open: boolean; onClose: () => void; onAttached: () => Promise<unknown>;
    /** Another list takes the picked modules instead of the event's tasks; it answers with the ones it could not take. */
    onPick?: (choices: PublishedExerciseChoice[]) => Promise<AttachFailure[]>;
    /** Modules the other list holds already: shown as picked before, not offered again. */
    taken?: readonly string[];
}) {
    const t = useT()
    const [searchInput, setSearchInput] = useState("");
    // The window opens ready for typing, not on its close button.
    const searchField = useRef<HTMLInputElement>(null);
    useEffect(() => {if (open) searchField.current?.focus();}, [open]);
    const [search, setSearch] = useState("");
    // The list follows the typing after a short pause; an outdated request is dropped.
    useEffect(() => {
        const id = setTimeout(() => setSearch(searchInput.trim()), searchInput.trim() ? 300 : 0);
        return () => clearTimeout(id);
    }, [searchInput]);
    // The module being read, in a window over this one.
    const [reading, setReading] = useState<PublishedExerciseChoice | null>(null);
    const [infrastructure, setInfrastructure] = useState<InfrastructureFilter>(infrastructureAllowed ? "all" : "no");
    const [tags, setTags] = useState<string[]>([]);
    const [levels, setLevels] = useState<CatalogDifficulty[]>([]);
    const [attached, setAttached] = useState<AttachedFilter>("all");
    const [suitability, setSuitability] = useState<SuitabilityFilter>("all");
    const defaultInfrastructure: InfrastructureFilter = infrastructureAllowed ? "all" : "no";
    const filtered = search !== "" || tags.length > 0 || levels.length > 0 || attached !== "all" || suitability !== "all" || infrastructure !== defaultInfrastructure;
    // The last run's failures, shown in the dialog with each set's message.
    const [failures, setFailures] = useState<{items: AttachFailure[]; total: number}>({items: [], total: 0});
    // 72508: the reservation cannot hold the set for all teams; the organizer can ask for an extension.
    const [needsExtension, setNeedsExtension] = useState(false);
    const [draft, setDraft] = useSessionDraftState<AttachDraft>(onPick ? "demo-modules" : "exercise-attachments", emptyDraft, {open});
    const latestDraft = useRef(draft);
    useLayoutEffect(() => {latestDraft.current = draft;}, [draft]);
    const picked = Array.isArray(draft?.selected) ? draft.selected : [];
    const variant = draft?.variant ?? 0;
    const variantMode = draft?.variantMode ?? 0;
    const setVariant = (value: number) => setDraft(current => ({...current, variant: value}));
    const setVariantMode = (value: 0 | 1) => setDraft(current => ({...current, variantMode: value}));
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState({current: 0, total: 0});
    // Filtered on the server: the list stops at 100, so a client-side filter would miss sets past it.
    const catalog = useQuery({
        queryKey: ["event-exercise-catalog", eventID, search, infrastructure, tags, levels, attached, suitability],
        queryFn: ({signal}) => getPublishedExerciseChoices(eventID, {search, infrastructure, tags, difficulties: levels, attached, suitability}, signal),
        enabled: open, refetchOnWindowFocus: false, placeholderData: previous => previous,
    });
    const shown = catalog.data?.length ?? 0;
    const matched = catalog.data?.[0]?.MatchedCount ?? shown;
    const available = catalog.data?.[0]?.AvailableCount ?? null;
    const unavailable = (choice: PublishedExerciseChoice) => choice.Infrastructure && !infrastructureAllowed;
    const notForEvents = (choice: PublishedExerciseChoice) => choice.Suitability === "not_for_events";
    // Another list may hold a module the event has as its task; the event itself takes it once.
    const selectable = (choice: PublishedExerciseChoice) => !(choice.Attached && !onPick) && !taken.includes(choice.ID) && !unavailable(choice) && !notForEvents(choice);
    // Why a set cannot be picked; an attached one needs no reason.
    const reason = (choice: PublishedExerciseChoice) => choice.Attached ? null
        : notForEvents(choice) ? t("manage.exercises.attachDialog.labChecked")
        : unavailable(choice) ? t(published ? "manage.exercises.attachDialog.needsInfrastructureAfter" : "manage.exercises.attachDialog.needsInfrastructure")
        : null;
    // A picked set is read through the latest list, so one that became attached drops out.
    const listed = new Map((catalog.data ?? []).map(choice => [choice.ID, choice]));
    const selection = picked.map(choice => listed.get(choice.ID) ?? choice).filter(selectable);
    const pickedIDs = new Set(selection.map(choice => choice.ID));
    const withoutFlag = selection.reduce((sum, choice) => sum + (choice.WithoutFlag ?? 0), 0);
    const single = selection.length === 1 ? selection[0] : null;
    const shownSelectable = (catalog.data ?? []).filter(selectable);
    const preview = useQuery({
        queryKey: ["event-exercise-preview", eventID, single?.PublishedVersionID, variant],
        queryFn: () => getPublishedExercisePreview(eventID, single!.PublishedVersionID, variant),
        enabled: open && !!single, refetchOnWindowFocus: false, placeholderData: previous => previous,
    });
    const variantCount = preview.data?.ID === single?.ID ? preview.data?.VariantCount ?? 1 : 1;

    function clearFeedback() {
        setFailures({items: [], total: 0});
        setNeedsExtension(false);
    }

    // Any change of the picked sets starts the variant choice over, as picking another set did.
    function setSelection(update: (current: PublishedExerciseChoice[]) => PublishedExerciseChoice[]) {
        clearFeedback();
        setDraft(current => ({selected: update(Array.isArray(current?.selected) ? current.selected : []), variant: 0, variantMode: 0}));
    }

    function toggle(choice: PublishedExerciseChoice) {
        if (!selectable(choice)) return;
        setSelection(current => current.some(item => item.ID === choice.ID) ? current.filter(item => item.ID !== choice.ID) : [...current, choice]);
    }

    function selectShown() {
        setSelection(current => [...current, ...shownSelectable.filter(choice => !current.some(item => item.ID === choice.ID))]);
    }


    function resetFilters() {
        setSearchInput(""); setSearch(""); setTags([]); setLevels([]); setAttached("all"); setSuitability("all"); setInfrastructure(defaultInfrastructure);
    }

    function close() {
        if (busy) return;
        setDraft(emptyDraft);
        clearFeedback();
        setReading(null);
        onClose();
    }

    // One request at a time; a failed set does not stop the rest. One picked set
    // keeps its variant choice, several get a variant per team.
    async function attach() {
        const items = selection;
        if (items.length === 0 || busy) return;
        const one = items.length === 1;
        const failed: AttachFailure[] = [];
        const added = new Set<string>();
        let extension = false;
        clearFeedback();
        setBusy(true);
        if (onPick) {
            try {
                const refused = await onPick(items);
                if (refused.length === 0) {setDraft(emptyDraft); onClose();}
                else setFailures({items: refused, total: items.length});
            } catch (error) {
                setFailures({items: items.map(item => ({id: item.ID, name: item.Name, message: attachmentActionError(error, t("manage.exercises.attachDialog.failed"))})), total: items.length});
            } finally {setBusy(false);}
            return;
        }
        try {
            for (const [index, item] of items.entries()) {
                setProgress({current: index + 1, total: items.length});
                try {
                    await attachEventExercise(eventID, item.PublishedVersionID, one ? variantMode : 0, one && variantMode === 1 ? variant : null);
                    added.add(item.ID);
                } catch (error) {
                    failed.push({id: item.ID, name: item.Name, message: attachmentActionError(error, t("manage.exercises.attachDialog.failed"))});
                    extension ||= isNotEnoughReserved(error);
                }
            }
            if (added.size > 0) {
                // The sets are attached: a failed refresh must not read as a failed attach.
                await onAttached().catch(() => undefined);
                toast.success(one ? t("manage.exercises.attachDialog.done") : tPlural("manage.exercises.attachDialog.doneMany", added.size));
            }
        } finally {
            setBusy(false);
            setProgress({current: 0, total: 0});
        }
        // Shown in the dialog: the organizer can retry or pick other sets.
        setFailures({items: failed, total: items.length});
        setNeedsExtension(extension);
        const current = latestDraft.current;
        const remaining = (Array.isArray(current?.selected) ? current.selected : []).filter(item => !added.has(item.ID));
        if (failed.length === 0 && remaining.length === 0) {setDraft(emptyDraft); onClose(); return;}
        if (added.size > 0) setDraft({selected: remaining, variant: 0, variantMode: 0});
    }

    const busyLabel = progress.total > 1 ? t("manage.exercises.attachDialog.addingProgress", {current: progress.current, total: progress.total}) : t("common.busy.adding");

    return <DialogModal open={open} onClose={close} size="lg" title={t("manage.exercises.attach")} description={t("manage.exercises.attachDialog.description")}
        footer={<><button className="ib-btn" type="button" disabled={busy} onClick={close}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="button" disabled={busy || selection.length === 0} onClick={() => void attach()} busy={busy} busyLabel={busyLabel}>{t("common.add")}</EventButton></>}>
        <div className="event-exercise-picker">
            <div className="event-exercise-editor__search">
                <label className="event-manage-field" htmlFor="exercise-search">{t("manage.exercises.attachDialog.search")}<input ref={searchField} id="exercise-search" className="event-manage-input" value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder={t("manage.exercises.attachDialog.searchPlaceholder")} maxLength={100} /></label>
            </div>
            {/* The filters in one row of selects: several choices for tags and
                difficulty, one for infrastructure and «already added». */}
            <div className="event-exercise-picker__filters">
                <CatalogTagSelect eventID={eventID} value={tags} onChange={setTags} enabled={open} />
                <EventMultiSelect ariaLabel={t("manage.exercises.attachDialog.difficultyFilter.label")} label={t("manage.exercises.attachDialog.difficultyFilter.label")}
                    emptyLabel={t("manage.exercises.attachDialog.difficultyFilter.any")} value={levels} onChange={next => setLevels(difficultyFilters.filter(level => next.includes(level)))}
                    options={difficultyFilters.map(level => ({value: level, label: level === "none" ? t("manage.exercises.attachDialog.difficultyFilter.none") : t(moduleDifficultyKey(level))}))} />
                <EventSelect ariaLabel={t("manage.exercises.attachDialog.infrastructure")} value={infrastructure} onValueChange={value => setInfrastructure(value as InfrastructureFilter)}
                    options={infrastructureFilters.map(option => filterOption("infrastructureChoice", "infrastructure", option))} />
                <EventSelect ariaLabel={t("manage.exercises.attachDialog.attachedFilter.label")} value={attached} onValueChange={value => setAttached(value as AttachedFilter)}
                    options={attachedFilters.map(option => filterOption("attachedChoice", "attached", option))} />
                <EventSelect ariaLabel={t("manage.exercises.attachDialog.suitabilityFilter.label")} value={suitability} onValueChange={value => setSuitability(value as SuitabilityFilter)}
                    options={suitabilityFilters.map(option => filterOption("suitabilityChoice", "suitability", option))} />
                {filtered && <button className="ib-btn ib-btn--ghost ib-btn--sm" type="button" onClick={resetFilters}>{t("manage.exercises.attachDialog.resetFilters")}</button>}
            </div>
            {!infrastructureAllowed && (infrastructure === "yes" || (infrastructure === "all" && !!catalog.data?.some(choice => choice.Infrastructure))) && <p className="event-exercise-picker__notice" role="status">
                {t(published ? "manage.exercises.attachDialog.noInfrastructure" : "manage.exercises.attachDialog.noInfrastructureWithHint")}
            </p>}
            {/* How many are listed and how many are picked, on one line. */}
            {catalog.isSuccess && shown > 0 && <div className="event-exercise-picker__selection">
                <p className="event-exercise-picker__count" aria-live="polite">
                    {available !== null ? t("manage.exercises.attachDialog.count", {shown, total: available}) : t("manage.exercises.attachDialog.countShown", {shown})}
                    {matched > shown && <> · {t("manage.exercises.attachDialog.countLimited", {matched})}</>}
                </p>
                <span className="event-exercise-picker__selected" aria-live="polite">{t("manage.exercises.attachDialog.selectedCount", {count: selection.length})}</span>
                <button className="ib-btn ib-btn--ghost ib-btn--sm" type="button" disabled={shownSelectable.every(choice => pickedIDs.has(choice.ID))} onClick={selectShown}>{t("manage.exercises.attachDialog.selectShown")}</button>
                {selection.length > 0 && <button className="ib-btn ib-btn--ghost ib-btn--sm" type="button" onClick={() => setSelection(() => [])}>{t("manage.exercises.attachDialog.clearSelection")}</button>}
            </div>}
            {catalog.isPending ? <EventLoading compact label={t("manage.exercises.attachDialog.catalogLoading")} />
                : catalog.isError ? <EventLoadError compact message={t("manage.exercises.attachDialog.catalogFailed")} error={catalog.error} onRetry={() => void catalog.refetch()} />
                : catalog.data.length === 0 ? (filtered
                    ? <EmptyState picture="search" message={t("manage.exercises.attachDialog.noFilterResults")} action={<button className="ib-btn ib-btn--sm" type="button" onClick={resetFilters}>{t("manage.exercises.attachDialog.resetFilters")}</button>} />
                    : <EmptyState picture="cards" message={t("manage.exercises.attachDialog.noResults")} />)
                : <ul className="event-exercise-picker__list">{catalog.data.map(choice => <li key={choice.ID}
                    className={`event-exercise-picker__row${pickedIDs.has(choice.ID) ? " is-selected" : ""}${selectable(choice) ? "" : " is-disabled"}`}>
                    {/* The mark picks the module; a press anywhere else on the card reads it. */}
                    <label className="ib-check event-exercise-picker__pick"><input type="checkbox" className="event-exercise-picker__check" checked={pickedIDs.has(choice.ID)} disabled={!selectable(choice)}
                        aria-label={t("manage.exercises.attachDialog.select", {name: choice.Name})} aria-describedby={reason(choice) ? `exercise-reason-${choice.ID}` : undefined}
                        onChange={() => toggle(choice)} /><span className="ib-check__box" aria-hidden="true" /></label>
                    <div className="event-exercise-picker__item" onClick={click => {
                        // Not a press on a badge (it has its tooltip) or anything else that acts by itself.
                        const own = (click.target as HTMLElement).closest("button, a, [tabindex]");
                        if (!own || !click.currentTarget.contains(own)) setReading(choice);
                    }}>
                        <span className="event-exercise-picker__name"><strong>{choice.Name}</strong>{choice.Infrastructure && <InfrastructureIcon />}</span>
                        {choice.Description && <span className="event-exercise-picker__desc">{choice.Description}</span>}
                        <span className="event-exercise-picker__tags">
                            {categories && choice.Tags.map(tag => <span key={tag} className="ib-tag ib-tag--sm ib-tag--category">{tag}</span>)}
                            <CatalogBadges choice={choice} needsStand={!choice.Attached && !notForEvents(choice) && unavailable(choice) ? reason(choice) : null} />
                        </span>
                        <ResourcesLine resources={choice.Resources} className="event-exercise-picker__resources" />
                        {reason(choice) && <span className="event-manage-visually-hidden" id={`exercise-reason-${choice.ID}`}>{reason(choice)}</span>}
                    </div>
                    <span className="event-exercise-picker__facts"><AverageDifficulty average={choice.AvgDifficulty} />{choice.TaskCount !== null && <span>{tPlural("manage.exercises.meta.challenges", choice.TaskCount)}</span>}</span>
                    <EventTooltip content={t("manage.exercises.attachDialog.readTip")} silent>{() => <button type="button" className="ib-icon-btn ib-icon-btn--sm" aria-label={t("manage.exercises.attachDialog.read", {name: choice.Name})} onClick={() => setReading(choice)}><Eye size={16} aria-hidden="true" /></button>}</EventTooltip>
                </li>)}</ul>}
            {failures.items.length > 0 && (failures.total === 1
                ? <p className="event-manage-feedback event-manage-feedback--error" role="alert">{failures.items[0].message}</p>
                : <div className="event-manage-feedback event-manage-feedback--error event-exercise-picker__failures" role="alert">
                    <p>{tPlural("manage.exercises.attachDialog.failedList", failures.items.length, {total: failures.total})}</p>
                    <ul>{failures.items.map(failure => <li key={failure.id}><strong>{failure.name}</strong><span>{failure.message}</span></li>)}</ul>
                </div>)}
            {needsExtension && <Link className="ib-btn" href="/manage/resources?request=1" onClick={close}>{t("manage.exercises.attachDialog.requestExtension")}</Link>}
            {onPick && selection.some(choice => choice.Attached) && <p className="event-manage-feedback" role="status">{t("manage.previewSettings.inEvent")}</p>}
            {!onPick && selection.length > 1 && <p className="event-exercise-picker__count">{t("manage.exercises.attachDialog.multiVariants")}</p>}
            {!onPick && single && variantCount > 1 && <fieldset className="event-exercise-picker__variants">
                <legend>{t("manage.exercises.attachDialog.variants")}</legend>
                <label className="event-exercise-editor__check"><input type="radio" name="variant-mode" checked={variantMode === 0} onChange={() => setVariantMode(0)} />{t("manage.exercises.attachDialog.variantPerTeam")}</label>
                <label className="event-exercise-editor__check"><input type="radio" name="variant-mode" checked={variantMode === 1} onChange={() => setVariantMode(1)} />{t("manage.exercises.attachDialog.variantForAll", {number: variant + 1})}</label>
                {variantMode === 1 && <EventSelect ariaLabel={t("manage.exercises.attachDialog.previewVariant")} value={String(variant)} options={Array.from({length: variantCount}, (_, index) => ({value: String(index), label: t("manage.exercises.attachDialog.variant", {number: index + 1})}))} onValueChange={value => setVariant(Number(value))} />}
            </fieldset>}
        </div>
        {reading && <CatalogPreview eventID={eventID} choice={reading} onClose={() => setReading(null)} />}
        {withoutFlag > 0 && <p className="event-manage-feedback" role="status">{t("manage.exercises.attachDialog.withoutFlag", {count: withoutFlag})}</p>}
    </DialogModal>;
}
