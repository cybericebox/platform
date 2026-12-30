"use client";

import toast from "react-hot-toast";
import {useTasksGate} from "./useTasksGate";
import { useT } from "@/i18n/useT"
import {createContext, useContext, useEffect, useMemo, useSyncExternalStore, useRef, useState, type ReactNode} from "react";
import {useQuery, useQueryClient, type QueryClient} from "@tanstack/react-query";
import {toastFailure} from "@/components/ui/toastApiError";
import {getPreviewBoard, previewBoardKey, resetPreviewRuns, startPreviewRun} from "@/api/participantPreview";
import {previewRunStartsSuspended, suspendPreviewRunStarts} from "@/api/previewRunLifecycle";
import {ApiErrorCode} from "@/api/apiErrors";
import {ParticipantChallengeError} from "@/api/participantChallenges";
import type {OwnBoard} from "@/api/participantChallenges";
import {EventButton} from "@/components/ui/EventButton";
import {usePathname, useRouter} from "next/navigation";
import {getCurrentUser} from "@/api/clientAuth";
import {ownTeamSchema} from "@/types/ownTeam";
import {getManageAccess, getManageConfig, type ManageConfig} from "@/api/manage";
import type {ParticipantForm} from "@/api/manageParticipantForm";
import {answerFileSchema, type AnswerFile} from "@/api/answerFiles";
import {z} from "zod";
import {ToolWindow} from "./tool-window/ToolWindow";
import {readPreviewCookie, setPreviewCookie} from "@/utils/previewCookie";
import {clearParticipantPreview, migratePreviewSnapshot, readPreviewSnapshot as snapshot, subscribePreviewSnapshot as subscribe, writePreviewSnapshot} from "@/utils/previewStorage";

const PreviewStateSchema = z.object({
    eventID: z.string().min(1), userID: z.string().min(1),
    status: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    outcome: z.enum(["approved", "pending", "rejected"]),
    answers: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), answerFileSchema])),
    team: ownTeamSchema.nullable(),
    // The demonstration tasks show whatever the event phase says and the dynamic ones run their labs.
    tasks: z.boolean().default(false),
    // New entries get an instance identity; legacy saved previews remain readable.
    sessionID: z.string().optional(),
    // Old snapshots predate start-time recording; their historical start cannot be recovered.
    startedAt: z.iso.datetime().optional(),
    // The event has no main page: a guest signs in before anything.
    signIn: z.boolean().optional(),
    // The pages agreed with in the demonstration, by their address, with the moment.
    agreed: z.record(z.string(), z.string()).optional(),
    // What was written to the organisers in the demonstration: kept with it, sent nowhere.
    reports: z.array(z.object({Kind: z.enum(["problem", "appeal"]), Body: z.string(), CreatedAt: z.string()})).optional(),
    // The panel page the person came from: the way back leads there.
    from: z.string().regex(/^\/manage(?:\/|$)/).optional(),
});
export type ParticipantPreviewState = z.infer<typeof PreviewStateSchema>;
function parseSnapshot(raw: string | null): ParticipantPreviewState | null {
    try {return PreviewStateSchema.safeParse(JSON.parse(raw ?? "null")).data ?? null;} catch {return null;}
}
function persist(next: ParticipantPreviewState | null) {
    if (!next) {clearParticipantPreview(); return;}
    setPreviewCookie(next.eventID);
    writePreviewSnapshot(JSON.stringify(next));
}
// Bind async work to both the browser preview instance and the current query-session authority.
// Query identity/removal is observed synchronously, so A -> B -> A cannot revive retired work.
function previewSessionFence(client: QueryClient, owner: ParticipantPreviewState) {
    const cache = client.getQueryCache();
    const identity = cache.find({queryKey: ["event-current-user"], exact: true});
    const access = cache.find({queryKey: ["event-management-access", owner.eventID], exact: true});
    let retired = false;
    const authorized = () => !!identity && cache.find({queryKey: identity.queryKey, exact: true}) === identity
        && identity.state.status === "success" && (identity.state.data as {ID?: string} | null)?.ID === owner.userID
        && !!access && cache.find({queryKey: access.queryKey, exact: true}) === access
        && access.state.status === "success" && (access.state.data as {CanManage?: boolean} | null)?.CanManage === true;
    const current = () => {
        if (retired || !authorized()) return null;
        const saved = parseSnapshot(snapshot());
        return saved?.eventID === owner.eventID && saved.userID === owner.userID && saved.sessionID === owner.sessionID ? saved : null;
    };
    const unsubscribe = cache.subscribe(event => {
        if ((event.query === identity || event.query === access) && !authorized()) retired = true;
    });
    return {current, valid: () => !!current(), dispose: () => {retired = true; unsubscribe();}};
}
type PreviewOperation = {kind: "reset" | "exit"; scope: ReturnType<typeof previewSessionFence>};

// The demonstration: from registration to results with the demonstration modules of the event and their labs.
type PreviewContextValue = {
    state: ParticipantPreviewState | null;
    config: ManageConfig | null;
    active: boolean;
    // The mode cookie names this event: the staff UI stays hidden, as in the server render, while the state loads.
    hinted: boolean;
    resetting: boolean;
    exiting: boolean;
    exitError: string | null;
    // The labs of the demonstration are being started.
    infraBusy: "starting" | null;
    start: (eventID: string, registration?: number) => void;
    update: (patch: Partial<Pick<ParticipantPreviewState, "status" | "outcome" | "answers" | "team" | "signIn" | "agreed" | "reports">>) => void;
    reset: () => void | Promise<boolean>; exit: (to?: string) => void | Promise<boolean>;
};
const noop = () => {};
// The event named by the mode cookie the server render read, while the browser has not yet confirmed the mode.
const CookieContext = createContext<string | null>(null);
const PreviewContext = createContext<PreviewContextValue>({state: null, config: null, active: false, hinted: false, resetting: false, exiting: false, exitError: null, infraBusy: null, start: noop, update: noop, reset: noop, exit: noop});
export function useParticipantPreview(eventID?: string) {
    const context = useContext(PreviewContext);
    const cookieEvent = useContext(CookieContext);
    return {...context, active: context.active && !!context.state && (!eventID || context.state.eventID === eventID), hinted: !!cookieEvent && (!eventID || cookieEvent === eventID)};
}

// This is UI-only state. Never seed auth, participant or team query caches from it.
// Actual task operations use isolated per-user preview APIs with the real session.
export function ParticipantPreviewProvider({children, serverCookie = null}: {children: ReactNode; serverCookie?: string | null}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [resetting, setResetting] = useState(false);
    const [exiting, setExiting] = useState(false);
    const [exitError, setExitError] = useState<string | null>(null);
    const operation = useRef<PreviewOperation | null>(null);
    useEffect(() => () => {operation.current?.scope.dispose(); operation.current = null;}, []);
    const [infraBusy, setInfraBusy] = useState<"starting" | null>(null);
    const router = useRouter();
    const pathname = usePathname();
    const identity = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const raw = useSyncExternalStore(subscribe, snapshot, () => null);
    const saved = useMemo(() => parseSnapshot(raw), [raw]);
    const access = useQuery({queryKey: ["event-management-access", saved?.eventID], queryFn: () => getManageAccess(saved!.eventID), enabled: !!saved && saved.userID === identity.data?.ID, retry: false, refetchOnWindowFocus: false});
    const state = saved && identity.isSuccess && saved.userID === identity.data?.ID && access.isSuccess && access.data.CanManage ? saved : null;
    // Identity and access still decide whether the saved mode may run. Passive failures never erase the mode.
    const settled = identity.isSuccess && (!saved || saved.userID !== identity.data?.ID || access.isSuccess || access.isError);
    useEffect(() => {
        if (!saved || !raw || snapshot() !== raw) return;
        const migrated = migratePreviewSnapshot(raw);
        // Upgrade only a still-current legacy session cookie, never a snapshot retired in another tab.
        if (migrated && snapshot() === raw && readPreviewCookie() === saved.eventID) setPreviewCookie(saved.eventID);
    }, [saved, raw]);
    useEffect(() => {if (!state && !operation.current) setInfraBusy(null);}, [state]);
    const config = useQuery({queryKey: ["event-management-config", state?.eventID], queryFn: () => getManageConfig(state!.eventID), enabled: !!state, retry: false, refetchOnWindowFocus: false});
    const cleanup = async (kind: "reset" | "exit", to = "/manage") => {
        if (!state || operation.current) return false;
        const token: PreviewOperation = {kind, scope: previewSessionFence(queryClient, state)};
        if (!token.scope.valid()) {token.scope.dispose(); return false;}
        operation.current = token;
        const launches = suspendPreviewRunStarts(state.eventID);
        setExitError(null);
        if (kind === "exit") setExiting(true); else setResetting(true);
        try {
            // A POST already sent may create a lab after DELETE; wait for every launch before the final cleanup.
            await launches.drain();
            if (!token.scope.valid()) return false;
            await resetPreviewRuns(state.eventID);
            if (!token.scope.valid()) return false;
            const belongsToPreview = (key: readonly unknown[]) =>
                (["event-participant-preview-board", "event-preview-results", "event-preview-vpn-lab"].includes(String(key[0])) && key[1] === state.eventID)
                || (key[1] === "preview" && key[2] === state.eventID);
            await queryClient.cancelQueries({predicate: query => belongsToPreview(query.queryKey)});
            if (!token.scope.valid()) return false;
            queryClient.removeQueries({predicate: query => belongsToPreview(query.queryKey)});
            const current = token.scope.current();
            if (!current) return false;
            persist(kind === "exit" ? null : {...current, startedAt: new Date().toISOString(), status: 0, answers: {}, team: null, tasks: true, agreed: {}, reports: []});
            if (kind === "reset") toast.success(t("participantPreview.resetDone"));
            router.push(kind === "exit" ? to : "/");
            return true;
        } catch (failure) {
            if (!token.scope.valid()) return false;
            if (kind === "exit") setExitError(t("participantPreview.exitFailed"));
            toastFailure(failure, t(kind === "exit" ? "participantPreview.exitFailed" : "participantPreview.resetFailed"));
            return false;
        } finally {
            launches.release(); token.scope.dispose();
            if (operation.current === token) {
                operation.current = null;
                if (kind === "exit") setExiting(false); else setResetting(false);
                setInfraBusy(null);
            }
        }
    };
    const exit = (to?: string) => cleanup("exit", to);
    const reset = () => cleanup("reset");
    // The hint comes only from the cookie the SERVER rendered with, and only until the identity and access answers
    // are in: it covers the first HTML and hydration. A client navigation (the server layout is not re-rendered)
    // starts with no hint and behaves as before the cookie existed.
    const hint = !settled && !state ? serverCookie : null;
    return <CookieContext.Provider value={hint}><PreviewContext.Provider value={{state, hinted: !!hint, config: config.data ?? null, resetting, exiting, exitError, infraBusy, active: !!state && !/^\/manage(?:\/|$)/.test(pathname), start: eventID => {
        const live = queryClient.getQueryState<{ID: string}>(["event-current-user"]);
        if (operation.current || !identity.isSuccess || !identity.data || live?.status !== "success" || live.data?.ID !== identity.data.ID) return;
        setInfraBusy(null); setExitError(null);
        persist({sessionID: crypto.randomUUID(), startedAt: new Date().toISOString(), eventID, userID: identity.data.ID, status: 0, outcome: "approved", answers: {}, team: null, tasks: true, ...(/^\/manage(?:\/|$)/.test(pathname) ? {from: pathname} : {})});
        router.push("/");
    }, update: patch => {const current = parseSnapshot(snapshot()); if (state && current?.userID === state.userID && current.eventID === state.eventID) persist({...current, ...patch, ...(patch.team ? {team: {...patch.team, Admitted: patch.team.MemberCount >= (patch.team.MinTeamSize ?? 1)}} : {})});}, reset, exit}}>
        {state && !/^\/manage(?:\/|$)/.test(pathname) && <ToolWindow key={state.startedAt} title={t("participantPreview.testsTitle")}>
            <div className="event-tool-window__pair">
                <EventButton type="button" className="ib-btn" busy={resetting} busyLabel={t("participantPreview.resetting")} disabled={resetting || exiting}
                    onClick={() => void reset()}>{t("participantPreview.reset")}</EventButton>
                <EventButton type="button" className="ib-btn" busy={exiting} busyLabel={t("participantPreview.exiting")} disabled={resetting || exiting}
                    onClick={() => void exit(state.from ?? "/manage")}>{t("participantPreview.leave")}</EventButton>
            </div>
            {exitError && <div className="event-manage-validation" role="alert">{exitError}</div>}
        </ToolWindow>}
        {state?.tasks && !/^\/manage(?:\/|$)/.test(pathname) && <PreviewInfrastructure owner={state} stopping={resetting || exiting} onBusy={busy => {if (!operation.current) setInfraBusy(busy);}} />}
        {children}
    </PreviewContext.Provider></CookieContext.Provider>;
}

// Launches the labs of the dynamic demonstration tasks that have no run, once per task: a lease that
// ended is not relaunched by itself, and a failed launch is told once, not retried in a loop.
function PreviewInfrastructure({owner, stopping, onBusy}: {owner: ParticipantPreviewState; stopping: boolean; onBusy: (busy: "starting" | null) => void}) {
    const t = useT()
    const queryClient = useQueryClient();
    const eventID = owner.eventID;
    const mounted = useRef(true);
    useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
    const key = useMemo(() => previewBoardKey(eventID), [eventID]);
    // No task is read and no stand started while the tasks are closed.
    const gate = useTasksGate(eventID);
    const board = useQuery({queryKey: key, queryFn: () => getPreviewBoard(eventID), enabled: gate.open, retry: false, refetchInterval: 10000});
    const attempted = useRef(new Set<string>());
    const working = useRef(false);
    const data = board.data;
    useEffect(() => {
        if (!data || working.current || stopping || previewRunStartsSuspended(eventID)) return;
        const wanted = [...new Set(data.Challenges.filter(task => task.PreviewDynamic && task.PreviewCanStart === true && !task.PreviewRunID && task.PreviewSelectionID).map(task => task.PreviewSelectionID!))]
            .filter(id => !attempted.current.has(id));
        if (wanted.length === 0) return;
        const scope = previewSessionFence(queryClient, owner);
        const current = () => mounted.current && scope.valid();
        if (!current()) {scope.dispose(); return;}
        wanted.forEach(id => attempted.current.add(id));
        working.current = true;
        onBusy("starting");
        void (async () => {
            try {
                for (const id of wanted) {
                    if (previewRunStartsSuspended(eventID) || !current()) break;
                    let run: Awaited<ReturnType<typeof startPreviewRun>>;
                    try {
                        run = await startPreviewRun(eventID, id);
                    } catch (failure) {
                        // Already starting elsewhere (another tab): the board poll picks the run up.
                        if (failure instanceof ParticipantChallengeError && failure.code === ApiErrorCode.PreviewLabStarting) continue;
                        throw failure;
                    }
                    if (!current()) break;
                    queryClient.setQueryData<OwnBoard>(key, current => current && ({...current, Challenges: current.Challenges.map(task => task.PreviewSelectionID === id ? {...task, PreviewRunID: run.ID, PreviewExpiresAt: run.ExpiresAt} : task)}));
                }
            } catch (failure) {if (current()) toastFailure(failure, t("participantPreview.infra.startFailed"));}
            finally {working.current = false; if (current()) onBusy(null); scope.dispose();}
        })();
    }, [t, data, stopping, eventID, owner, queryClient, key, onBusy]);
    return null;
}

// File answers in the demonstration keep metadata only; no upload endpoint is called.
export async function previewAnswerFile(file: File): Promise<AnswerFile> {
    return {id: `preview-${crypto.randomUUID()}`, name: file.name, size: file.size, contentType: file.type};
}

export function participantPreviewForm(form: ParticipantForm | null): ParticipantForm | null {
    return form ? {...form, Document: {...form.Document, blocks: form.Document.blocks.filter(block => !(block.type === "field" && block.staffOnly))}} : null;
}
