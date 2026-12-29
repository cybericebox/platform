"use client";

import {useEffect, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {Eye, Play, Plus, Trash2} from "lucide-react";
import {Details, DetailsSplit} from "@ui/page/Details";
import {SelectionBar} from "@ui/table/SelectionBar";
import {getModuleReading} from "@/api/manageChallenges";
import {getPreviewCatalog, type PreviewSelection} from "@/api/managePreviewSettings";
import {getManageConfig, getManageLifecycle} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {Checkbox} from "@host/components/ui/checkbox";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {useSessionDraftState} from "../manualDraft";
import {PageAction, PageName} from "../PageLine";
import {useParticipantPreview} from "../../ParticipantPreview";
import {AttachExerciseDialog} from "./AttachExerciseDialog";
import {exercisesAppURL} from "./attachmentModel";
import {averageLevel} from "./CatalogStats";
import {useReturnURL} from "./ExerciseAttachments";
import {exercisesOrigin} from "@/utils/origins";
import {StandSign} from "./SetCardPopovers";
import {SortableList} from "./SortableList";
import {TaskPreviewDialog} from "./TaskPreviewDialog";
import {useDemoModules, type DemoModule} from "./useDemoModules";
import "./challengesManage.css";
import "./demoModules.css";
import {moduleDifficultyKey} from "@ui/difficulty/difficulty";

const LEVELS = ["elementary", "easy", "medium", "hard", "expert"];

/** The difficulty of a module in a word: the mean of its tasks; "—" while not known. */
function useDifficultyWord() {
    const t = useT();
    return (module: DemoModule) => {
        const ranks = (module.tasks ?? []).map(task => LEVELS.indexOf(task.Difficulty) + 1).filter(rank => rank > 0);
        if (ranks.length === 0) return "—";
        const word = t(moduleDifficultyKey(averageLevel(ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length)));
        return word.charAt(0).toLocaleUpperCase() + word.slice(1);
    };
}

// «Демонстрація»: the modules the organizer shows before the event, never its real tasks. The list is ordered by hand,
// a module is read in the panel beside it, and every change is saved at once.
export function DemoModulesPage() {
    const t = useT();
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const preview = useParticipantPreview();
    const {settings, modules, save} = useDemoModules(eventID);
    const difficulty = useDifficultyWord();
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const [adding, setAdding] = useSessionDraftState("demo-attachment-open", false, {dirty: () => false});
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [chosen, setChosen] = useState<string | null>(null);
    const [removing, setRemoving] = useState<string[] | null>(null);
    const returnURL = useReturnURL();

    // Back from the catalog editor, where a module of the event's own was made: the choice is open.
    useEffect(() => {
        const url = new URL(window.location.href);
        if (!url.searchParams.has("add")) return;
        url.searchParams.delete("add");
        window.history.replaceState(window.history.state, "", url);
        if (canManage) setAdding(true);
    }, [canManage, setAdding]);
    const comeBack = returnURL && (() => {const url = new URL(returnURL); url.searchParams.set("add", "1"); return url.toString();})();

    const selected = modules.filter(module => picked.has(module.id)).map(module => module.id);
    const open = modules.find(module => module.id === chosen) ?? null;
    const pick = (id: string, on: boolean) => setPicked(current => {
        const next = new Set(current);
        if (on) next.add(id); else next.delete(id);
        return next;
    });
    const reorder = (ids: string[]) => void save(current => [...current].sort((a, b) => ids.indexOf(a.ExerciseVersionID) - ids.indexOf(b.ExerciseVersionID)));
    const remove = (ids: string[]) => {
        setRemoving(null);
        setPicked(new Set());
        if (chosen && ids.includes(chosen)) setChosen(null);
        void save(current => current.filter(item => !ids.includes(item.ExerciseVersionID)));
    };

    // The picker gives modules; the demonstration keeps a variant of each.
    async function add(choices: Array<{ID: string; Name: string; PublishedVersionID: string}>) {
        const catalog = await getPreviewCatalog(eventID, "");
        const added: PreviewSelection[] = [];
        const failed: Array<{id: string; name: string; message: string}> = [];
        for (const choice of choices) {
            const item = catalog.find(entry => entry.ExerciseVersionID === choice.PublishedVersionID);
            const variant = item?.Eligible ? item.Variants[0] : undefined;
            if (!variant) {
                failed.push({id: choice.ID, name: choice.Name, message: t(`manage.previewSettings.reason.${item?.Reason || "restricted_access"}`)});
                continue;
            }
            added.push({ExerciseVersionID: choice.PublishedVersionID, VariantID: variant.ID, VariantIndex: variant.Index, VariantPosition: variant.Position, Name: choice.Name});
        }
        if (added.length) await save(current => [...current.filter(item => !added.some(next => next.ExerciseVersionID === item.ExerciseVersionID)), ...added]);
        return failed;
    }

    if (settings.isPending) return <EventLoading event={event} />;
    if (settings.isError && !settings.data) return <EventLoadError message={t("manage.previewSettings.loadFailed")} error={settings.error} onRetry={() => void settings.refetch()} />;

    const columns = [t("manage.exercises.col.tasks"), t("manage.exercises.facts.difficulty"), t("manage.exercises.col.stand")];
    return <div className="event-manage-settings event-demo ib-index event-table-bleed">
        <PageName>{t("manage.nav.tab.testModules")}</PageName>
        <PageAction>
            {/* The saved set is what runs. */}
            {canManage && <button type="button" className="ib-btn" disabled={modules.length === 0} onClick={() => preview.start(eventID, event.Registration)}><Play size={16} aria-hidden="true" />{t("manage.previewSettings.run")}</button>}
            {canManage && <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger className="ib-btn ib-btn--primary" type="button"><Plus size={16} aria-hidden="true" />{t("manage.people.add")}</DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                    <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setAdding(true)}>{t("manage.exercises.attach")}</DropdownMenu.Item>
                    <DropdownMenu.Item className="ib-listbox__opt" asChild><a href={exercisesAppURL(exercisesOrigin, "new", {eventID, returnURL: comeBack})}>{t("manage.exercises.create")}</a></DropdownMenu.Item>
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>}
        </PageAction>
        <DetailsSplit details={open ? <DemoDetails key={open.id} module={open} difficulty={difficulty(open)} canManage={canManage} onClose={() => setChosen(null)}
            onVariant={variant => void save(current => current.map(item => item.ExerciseVersionID === open.id ? {...item, VariantID: variant.ID, VariantIndex: variant.Index, VariantPosition: variant.Position} : item))} /> : null}>
            <div className="event-demo__frame">
                {canManage && selected.length > 0 && <SelectionBar count={selected.length} onClear={() => setPicked(new Set())}>
                    <button type="button" className="ib-btn ib-btn--danger" onClick={() => setRemoving(selected)}>{t("manage.previewSettings.removeChosen")}</button>
                </SelectionBar>}
                {modules.length === 0
                    ? <EmptyState picture="table" message={t("manage.previewSettings.empty")} />
                    : <>
                        <div className="event-demo__head">
                            {/* The room of the grip. */}
                            <span />
                            <span className="event-demo__all">{canManage && <Checkbox aria-label={t("ui.table.selectAll")} checked={selected.length === modules.length}
                                ref={node => {if (node) node.indeterminate = selected.length > 0 && selected.length < modules.length;}}
                                onChange={() => setPicked(selected.length === modules.length ? new Set() : new Set(modules.map(module => module.id)))} />}</span>
                            <span>{t("manage.exercises.col.module")}</span>{columns.map(column => <span key={column}>{column}</span>)}
                        </div>
                        <SortableList ariaLabel={t("manage.nav.tab.testModules")} items={modules} itemID={module => module.id} itemName={module => module.name} disabled={!canManage} onReorder={reorder}
                            renderItem={module => ({
                                selected: module.id === chosen,
                                content: <div className="event-demo__row">
                                    <span className="event-demo__pick">{canManage && <Checkbox aria-label={t("manage.previewSettings.select", {name: module.name})} checked={picked.has(module.id)} onChange={change => pick(module.id, change.target.checked)} />}</span>
                                    <button type="button" className="event-demo__name" aria-pressed={module.id === chosen} onClick={() => setChosen(current => current === module.id ? null : module.id)}>
                                        <strong>{module.name}</strong>
                                        {module.inEvent && <small>{t("manage.previewSettings.inEvent")}</small>}
                                        {module.selection.Reason && <small>{t(`manage.previewSettings.unavailableReason.${module.selection.Reason}`)}</small>}
                                    </button>
                                    <span className="ib-num"><span className="ib-sr">{columns[0]}: </span>{module.tasks?.length ?? "—"}</span>
                                    <span><span className="ib-sr">{columns[1]}: </span>{difficulty(module)}</span>
                                    <span>{module.infrastructure && <StandSign ready={null} />}</span>
                                </div>,
                                actions: canManage ? <EventTooltip content={t("manage.previewSettings.removeOne")} silent>{() => <button type="button" className="ib-icon-btn ib-icon-btn--sm ib-btn--danger-icon" aria-label={t("manage.previewSettings.remove", {name: module.name})} onClick={() => setRemoving([module.id])}><Trash2 size={16} aria-hidden="true" /></button>}</EventTooltip> : undefined,
                            })} />
                        <p className="event-demo__total">{t("manage.previewSettings.total", {count: modules.length})}</p>
                    </>}
            </div>
        </DetailsSplit>
        <ConfirmDialog open={removing !== null} tone="danger" busy={false} busyLabel={t("common.busy.saving")} title={tPlural("manage.previewSettings.removeTitle", removing?.length ?? 1)} description={t("manage.previewSettings.removeBody")}
            confirmLabel={t("manage.previewSettings.removeConfirm")} onCancel={() => setRemoving(null)} onConfirm={() => remove(removing ?? [])} />
        {canManage && config.data && <AttachExerciseDialog eventID={eventID} infrastructureAllowed={config.data.InfrastructureAllowed} published={!!lifecycle.data && lifecycle.data.Status !== "not_published"}
            categories={false} open={adding} onClose={() => setAdding(false)} onAttached={async () => undefined} onPick={add} taken={modules.flatMap(module => module.exerciseID ?? [])} />}
    </div>;
}

/** One module beside the list: its facts and its tasks, each read by the eye. */
function DemoDetails({module, difficulty, canManage, onClose, onVariant}: {
    module: DemoModule; difficulty: string; canManage: boolean; onClose: () => void; onVariant: (variant: DemoModule["variants"][number]) => void;
}) {
    const t = useT();
    const [reading, setReading] = useState<number | null>(null);
    const variant = module.selection.VariantPosition ?? 0;
    // The text is a read of its own, with the access of the catalogue.
    const text = useQuery({
        queryKey: ["module-reading", module.exerciseID, module.id, variant],
        queryFn: () => getModuleReading(module.exerciseID!, module.id, variant),
        enabled: reading !== null && !!module.exerciseID, retry: false, refetchOnWindowFocus: false,
    });
    const tasks = module.tasks ?? [];
    const task = reading === null ? undefined : tasks[reading];
    const read = reading === null ? undefined : text.data?.Tasks[reading];
    return <Details title={module.name} onClose={onClose}>
        <div className="event-set-facts"><dl>
            <div><dt>{t("manage.exercises.facts.difficulty")}</dt><dd>{difficulty}</dd></div>
            {module.variants.length > 1 && <div><dt>{t("manage.previewSettings.variantLabel")}</dt><dd>
                <EventSelect ariaLabel={t("manage.previewSettings.variant", {name: module.name})} disabled={!canManage} value={module.selection.VariantID}
                    options={module.variants.map(item => ({value: item.ID, label: t("manage.previewSettings.variantNumber", {number: item.Index + 1})}))}
                    onValueChange={id => {const next = module.variants.find(item => item.ID === id); if (next) onVariant(next);}} />
            </dd></div>}
            {module.infrastructure && <div><dt>{t("manage.exercises.col.stand")}</dt><dd><StandSign ready={null} /></dd></div>}
        </dl></div>
        {module.inEvent && <p className="event-demo__warn">{t("manage.previewSettings.inEvent")}</p>}
        {module.tasks === null ? <EventLoading compact />
            : <ul className="event-demo__tasks">{tasks.map((item, index) => <li key={`${index}-${item.Name}`}>
                <span>{item.Name}</span>
                <small>{item.HintCount > 0 ? tPlural("manage.exercises.attachDialog.hints", item.HintCount) : ""}</small>
                <EventTooltip content={t("manage.challenges.task.readTip")} silent>{() => <button type="button" className="ib-icon-btn ib-icon-btn--sm" aria-label={t("manage.challenges.task.read", {name: item.Name})} onClick={() => setReading(index)}><Eye size={16} aria-hidden="true" /></button>}</EventTooltip>
            </li>)}</ul>}
        {task && <TaskPreviewDialog title={task.Name} onClose={() => setReading(null)}
            tools={text.isLoading ? <EventLoading compact /> : text.isError ? <p className="event-manage-notice">{t("manage.exercises.attachDialog.textClosed")}</p> : undefined}
            tasks={[{key: task.Name, name: task.Name, text: read?.Description, texts: read?.Texts, placeholders: read?.Placeholders,
                options: read ? [...read.Options, ...read.Left, ...read.Right] : [], files: read?.Files}]} />}
    </Details>;
}
