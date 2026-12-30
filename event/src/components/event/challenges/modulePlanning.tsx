"use client";

import toast from "react-hot-toast";
import {savedToast} from "@/components/ui/feedback";
import {useRef, useState, type ReactNode} from "react";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {MoreHorizontal} from "lucide-react";
import {useT} from "@/i18n/useT";
import {getEventExerciseAttachments, openEventExercise, setModulesShowing, type EventExerciseAttachment} from "@/api/manageChallenges";
import {getManageStages, type ManageStage} from "@/api/manageStages";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toastFailure} from "@/components/ui/toastApiError";
import {eventStarted} from "../useLiveSchedule";
import {ShowingDialog} from "../manage/exercises/ShowingDialog";
import {blockerOf, SHOWING, showingOf, type Showing} from "../manage/exercises/showingModel";
import {useModuleOrder} from "../manage/exercises/useModuleOrder";
import {moveItem} from "@/components/ui/sortableOrder";
import {momentWords} from "./StateScene";
import type {ModuleCoverData} from "@/utils/moduleCover";

// Where the panel keeps the modules of the event.
export const modulesHref = "/manage/modules";

// What keeps a module from the participants now: nobody planned a moment, or it comes later. null: they see it.
export type ModulePlan = {at: string | null} | null;

export function modulePlan(set: Pick<EventExerciseAttachment, "OpenMode" | "OpenedAt" | "ShownAt" | "StageID">, stage: ManageStage | undefined, started: boolean, startAt: string, now: number): ModulePlan {
    if (set.OpenMode === SHOWING.notChosen || set.OpenMode === SHOWING.byButton && !set.OpenedAt) return {at: null};
    const waits = stage?.State === "upcoming";
    // A part started by its button has no promised moment.
    if (waits && stage.StartMode === 1 && !stage.StartedAt) return {at: null};
    const moments = [set.ShownAt ?? (started ? null : startAt), waits ? stage.OpensAt : null].filter((at): at is string => !!at && Date.parse(at) > now);
    return moments.length ? {at: moments.sort((a, b) => Date.parse(b) - Date.parse(a))[0]} : null;
}

type Placed = Pick<EventExerciseAttachment, "ID" | "ExerciseName" | "OpenMode" | "OpenedAt" | "ShownAt" | "StageID" | "After" | "CloseAt" | "CloseAfterSeconds">;

export type ModuleState =
    // Participants never get to it: nothing is chosen, or it comes after a module with nothing chosen.
    {kind: "unset"} | {kind: "blocked"; after: string} |
    // Chosen, but not on the participants' page yet.
    {kind: "manual"} | {kind: "withPart"} | {kind: "opens"; at: string} |
    // On the page now, or already shut again.
    {kind: "now"} | {kind: "closed"};

// Where a module stands for the participants at this moment.
export function moduleState(set: Placed, all: Placed[], stage: ManageStage | undefined, started: boolean, startAt: string, now: number): ModuleState {
    if (set.OpenMode === SHOWING.notChosen) return {kind: "unset"};
    const after = blockerOf(set, all);
    if (after) return {kind: "blocked", after};
    if (set.OpenMode === SHOWING.byButton && !set.OpenedAt) return {kind: "manual"};
    const plan = modulePlan(set, stage, started, startAt, now);
    if (plan) return plan.at ? {kind: "opens", at: plan.at} : {kind: "withPart"};
    const shown = set.ShownAt ? Date.parse(set.ShownAt) : NaN;
    const closes = set.CloseAt ? Date.parse(set.CloseAt) : set.CloseAfterSeconds ? shown + set.CloseAfterSeconds * 1000 : NaN;
    return closes <= now ? {kind: "closed"} : {kind: "now"};
}

// mark: why participants do not have it (yet), and the module is drawn pale. problem: nobody will have it unless the
// organiser acts. live: what stands for one they do have. setup opens the window of the panel.
export type ModuleControl = {cover?: ModuleCoverData | null; coverURL?: string | null; name: string; mark: string; menu: ReactNode; problem?: boolean; live?: string; setup?: () => void; openMenu?: () => void};

// The order of the modules as they stand on the page; `move` takes the whole new order. The same as on «Порядок і вигляд».
export type ModuleOrder = {ids: string[]; move: (ids: string[]) => void};

export const byOrder = <T,>(list: T[], id: (item: T) => string, order: ModuleOrder | undefined): T[] => {
    if (!order) return list;
    const place = (item: T) => { const at = order.ids.indexOf(id(item)); return at < 0 ? order.ids.length : at; };
    return [...list].sort((a, b) => place(a) - place(b));
};

// The planning of the modules on the task page, for whoever may change the tasks: every module says whether the
// participants have it and when they will, and the few actions of the panel stand right there. The same calls, rights
// and journal as in the panel.
export function useModulePlanning(event: PublicEventInfo, enabled: boolean, solvedModules: ReadonlySet<string>): {modules: Map<string, ModuleControl>; order: ModuleOrder | undefined; dialogs: ReactNode; pending: boolean} {
    const t = useT()
    const client = useQueryClient();
    const key = ["event-board-modules", event.EventID];
    const modules = useQuery({queryKey: key, queryFn: () => getEventExerciseAttachments(event.EventID), enabled, retry: false, refetchInterval: 30_000});
    const stages = useQuery({queryKey: ["event-management-stages", event.EventID], queryFn: () => getManageStages(event.EventID), enabled, retry: false, refetchOnWindowFocus: false});
    // Pressing a module that does not open shows its menu.
    const [menuOf, setMenuOf] = useState<string | null>(null);
    const [hiding, setHiding] = useState<string | null>(null);
    const [timing, setTiming] = useState<string | null>(null);
    // One change at a time, in the order they were made.
    const queue = useRef(Promise.resolve());
    const pending = useRef(0);
    const change = (id: string, patch: Partial<EventExerciseAttachment>, send: () => Promise<unknown>, done: () => void) => {
        const before = client.getQueryData<EventExerciseAttachment[]>(key);
        client.setQueryData<EventExerciseAttachment[]>(key, list => list?.map(item => item.ID === id ? {...item, ...patch} : item));
        pending.current += 1;
        queue.current = queue.current.then(send).then(done, failure => {
            client.setQueryData(key, before);
            toastFailure(failure, t("challenges.plan.failed"));
        }).then(() => {
            pending.current -= 1;
            if (pending.current === 0) void Promise.all([client.invalidateQueries({queryKey: key}), client.invalidateQueries({queryKey: ["event-moderators-board", event.EventID]})]);
        });
    };
    const show = (set: EventExerciseAttachment, showing: Showing) =>
        change(set.ID, {...showing, ShownAt: showing.OpenMode === SHOWING.atTime ? showing.OpenAt : null}, () => setModulesShowing(event.EventID, [set.ID], showing), () => savedToast(t, "saved.moduleShowing"));
    // As of the last read of the modules: it repeats every half a minute.
    const now = modules.dataUpdatedAt;
    const sorted = useModuleOrder(event.EventID, enabled, {enabled, every: 30_000});
    const order: ModuleOrder | undefined = enabled && sorted.items.length > 1 ? {ids: sorted.items.map(item => item.ID), move: sorted.reorder} : undefined;
    const step = (id: string, by: -1 | 1) => {
        const from = order?.ids.indexOf(id) ?? -1;
        const next = from < 0 ? undefined : moveItem(order!.ids, from, from + by);
        return next && next !== order!.ids ? () => order!.move(next) : undefined;
    };
    const started = eventStarted(event);
    const listed = enabled ? (modules.data ?? []).filter(item => !item.SupersededAt && !item.DetachedAt) : [];
    const controls = new Map<string, ModuleControl>();
    for (const set of listed) {
        const stage = stages.data?.find(item => item.ID === set.StageID);
        const state = moduleState(set, listed, stage, started, event.StartTime, now);
        const hidden = set.OpenMode === SHOWING.notChosen;
        const planned = state.kind !== "now" && state.kind !== "closed";
        const problem = state.kind === "unset" || state.kind === "blocked";
        const showable = planned && state.kind !== "blocked" && started && (!stage || stage.State === "open");
        const mark = state.kind === "unset" ? t("challenges.plan.unset")
            : state.kind === "blocked" ? t("manage.showing.blocked", {name: state.after})
            : state.kind === "manual" ? t("challenges.plan.manual")
            : state.kind === "withPart" ? t("challenges.plan.withPart")
            : state.kind === "opens" ? t("challenges.plan.opens", momentWords(state.at, now)) : "";
        const showNow = () => {
            if (set.OpenMode === SHOWING.byButton) change(set.ID, {OpenedAt: new Date().toISOString(), ShownAt: new Date().toISOString()}, () => openEventExercise(event.EventID, set.ID), () => toast.success(t("manage.now.moduleOpened"), {id: "saved"}));
            else show(set, {...showingOf(set), OpenMode: SHOWING.atStart, OpenAt: null, OpenAfterSeconds: null});
        };
        const up = step(set.ID, -1);
        const down = step(set.ID, 1);
        controls.set(set.ID, {
            name: set.ExerciseName, mark, problem, cover: set.Cover, coverURL: set.CoverURL,
            live: state.kind === "now" ? t("challenges.plan.live") : state.kind === "closed" ? t("challenges.plan.closed") : undefined,
            setup: () => setTiming(set.ID),
            openMenu: () => setMenuOf(set.ID),
            menu: <DropdownMenu.Root modal={false} open={menuOf === set.ID} onOpenChange={open => setMenuOf(open ? set.ID : null)}>
                <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm event-set-menu" type="button" aria-label={t("challenges.plan.actions", {name: set.ExerciseName})}><MoreHorizontal size={16} aria-hidden="true" /></DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={4} align="end" collisionPadding={8}>
                    <DropdownMenu.Label className="event-menu-heading">{t("challenges.plan.only")}</DropdownMenu.Label>
                    {showable && <DropdownMenu.Item className="ib-listbox__opt" onSelect={showNow}>{t("challenges.plan.showNow")}</DropdownMenu.Item>}
                    <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setTiming(set.ID)}>{t("challenges.plan.setup")}</DropdownMenu.Item>
                    {up && <DropdownMenu.Item className="ib-listbox__opt" onSelect={up}>{t("challenges.plan.up")}</DropdownMenu.Item>}
                    {down && <DropdownMenu.Item className="ib-listbox__opt" onSelect={down}>{t("challenges.plan.down")}</DropdownMenu.Item>}
                    {!hidden && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => solvedModules.has(set.ID) || set.HasAttempts ? setHiding(set.ID) : hide(set)}>{t("challenges.plan.hide")}</DropdownMenu.Item>}
                    <DropdownMenu.Item className="ib-listbox__opt" asChild><Link href={`${modulesHref}?module=${set.ID}`}>{t("challenges.plan.tasks")}</Link></DropdownMenu.Item>
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>,
        });
    }
    function hide(set: EventExerciseAttachment) {
        show(set, {OpenMode: SHOWING.notChosen, OpenAt: null, OpenAfterSeconds: null, CloseAt: null, CloseAfterSeconds: null});
    }
    const timed = listed.find(item => item.ID === timing);
    const timedStage = stages.data?.find(item => item.ID === timed?.StageID);
    const hidden = listed.find(item => item.ID === hiding);
    const dialogs = <>
        {timed && <ShowingDialog initial={showingOf(timed)} subject={timed.ExerciseName} inPart={timed.StageID !== null} busy={false}
            window={timedStage ? {start: timedStage.OpensAt, end: timedStage.ClosesAt} : {start: event.StartTime, end: event.FinishTime ?? null}}
            onCancel={() => setTiming(null)} onSave={showing => { show(timed, showing); setTiming(null); }} />}
        {hidden && <ConfirmDialog open title={t("challenges.plan.hideTitle")} description={t("challenges.plan.hideSolved")} subject={hidden.ExerciseName} confirmLabel={t("challenges.plan.hide")} busyLabel={t("common.busy.saving")}
            onCancel={() => setHiding(null)} onConfirm={() => { hide(hidden); setHiding(null); }} />}
    </>;
    return {modules: controls, order, dialogs, pending: enabled && modules.isPending};
}
