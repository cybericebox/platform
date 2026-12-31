"use client";

import {PlainNumberField} from "@ui/controls/number-field";
import {useId, useState, type FormEvent} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {Search} from "lucide-react";
import {ApiErrorCode, apiErrorText, errorDetailCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {copyStageTeams, getStageTeams, previewStageTeams, setStageTeams, type ManageStage, type RatingPreviewTeam, type StageTeams} from "@/api/manageStages";
import {getManageTeams} from "@/api/manageTeams";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {useT} from "@/i18n/useT";
import {t} from "@/i18n/t";
import {getLocale} from "@/utils/language";
import {partLabel, partOptions} from "@/utils/partLabel";
import {Seg} from "./Seg";
import {stageTeamsKey} from "./stageTeamsKey";

const EVERYBODY = 0;
const CHOSEN = 1;
const SEARCH_FROM = 10;
// The whole ranking, for the order of the list and each team's place.
const ALL_PLACES = 100000;
const teamListKey = (eventID: string) => ["event-management-stage-team-list", eventID];

// How the teams are chosen: by hand, or a condition that marks them in the list.
type Way = "manual" | "rating" | "part";
type Rule = "top" | "min";

// Every team of the event, page after page (the picker needs the whole list).
async function loadTeamNames(eventID: string): Promise<{ID: string; Name: string}[]> {
    const out: {ID: string; Name: string}[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 100; page++) {
        const result = await getManageTeams(eventID, cursor, {}, 100);
        out.push(...result.Items.map(team => ({ID: team.ID, Name: team.Name})));
        if (!result.NextCursor) break;
        cursor = result.NextCursor;
    }
    return out;
}

// «Втратять доступ: A, B, C і ще 4»: up to five names, then how many more.
function losingText(names: string[], count: number): string {
    const head = names.slice(0, 5).join(", ");
    const more = Math.max(count, names.length) - Math.min(names.length, 5);
    return t("manage.stages.teams.confirmBody", {names: more > 0 ? `${head} ${t("manage.stages.teams.confirmMore", {count: more})}` : head});
}

const decimal = (value: number) => value.toLocaleString(getLocale(), {minimumFractionDigits: 1, maximumFractionDigits: 1});

// Which teams take part in a part. The way of choosing stands above the list; a condition marks the teams in the list at
// once, and what it marked can still be changed by hand. «All teams» is the standing choice: later teams take part too.
export function StageTeamsDialog({eventID, stage, others, current, onClose}: {eventID: string; stage: ManageStage; others: ManageStage[]; current: StageTeams; onClose: () => void}) {
    const t = useT()
    const id = useId();
    const queryClient = useQueryClient();
    const [everybody, setEverybody] = useState(current.Mode !== CHOSEN);
    const [manual, setManual] = useState<string[]>(() => current.Mode === CHOSEN ? current.Teams.map(team => team.TeamID) : []);
    // A condition's marks changed by hand: the list is the hand's until the condition is applied again.
    const [edited, setEdited] = useState(false);
    const [way, setWay] = useState<Way>("manual");
    const [from, setFrom] = useState("event");
    const [rule, setRule] = useState<Rule>("top");
    const [top, setTop] = useState("10");
    const [minimum, setMinimum] = useState("50");
    const [part, setPart] = useState("");
    const [tookPartOnly, setTookPartOnly] = useState(false);
    const [search, setSearch] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    // «Оберіть хоча б одну команду» is said after a try to save, not before anything was touched.
    const [tried, setTried] = useState(false);
    const [confirm, setConfirm] = useState<{names: string[]; count: number} | null>(null);

    const sources = others.filter(item => item.ID !== stage.ID);
    const chosenPart = part || (sources[0]?.ID ?? "");
    // There is a rating once something has begun.
    const rated = others.some(item => item.State !== "upcoming");
    const ways: {value: Way; label: string}[] = [{value: "manual", label: t("manage.stages.teams.way.manual")},
        ...(rated ? [{value: "rating" as const, label: t("manage.stages.teams.way.rating")}] : []),
        ...(sources.length ? [{value: "part" as const, label: t("manage.stages.teams.way.part")}] : [])];

    const list = useQuery({queryKey: teamListKey(eventID), queryFn: () => loadTeamNames(eventID), refetchOnWindowFocus: false});

    const number = rule === "top" ? Number(top) : Number(minimum);
    const numberValid = rule === "top" ? Number.isInteger(number) && number >= 1 : (minimum !== "" && number >= 0 && number <= 100);
    const rating = useQuery({queryKey: ["event-management-stage-rating", eventID, stage.ID, from, rule, number], enabled: way === "rating" && numberValid, refetchOnWindowFocus: false, placeholderData: keepPreviousData, retry: false,
        queryFn: () => previewStageTeams(eventID, stage.ID, rule === "top" ? {from, top: number} : {from, minRating: number})});
    const ranking = useQuery({queryKey: ["event-management-stage-ranking", eventID, stage.ID, from], enabled: way === "rating", refetchOnWindowFocus: false, placeholderData: keepPreviousData, retry: false,
        queryFn: () => previewStageTeams(eventID, stage.ID, {from, top: ALL_PLACES})});
    const sourceTeams = useQuery({queryKey: stageTeamsKey(eventID, chosenPart), enabled: way === "part" && !tookPartOnly && !!chosenPart, refetchOnWindowFocus: false,
        queryFn: () => getStageTeams(eventID, chosenPart)});
    const tookPart = useQuery({queryKey: ["event-management-stage-took-part", eventID, stage.ID, chosenPart], enabled: way === "part" && tookPartOnly && !!chosenPart, refetchOnWindowFocus: false, retry: false,
        queryFn: () => previewStageTeams(eventID, stage.ID, {from: chosenPart, tookPart: true})});

    const all = list.data ?? [];
    const marked: string[] | undefined = way === "rating" ? rating.data?.Teams.map(team => team.TeamID)
        : way === "part" && tookPartOnly ? tookPart.data?.Teams.map(team => team.TeamID)
        : way === "part" && sourceTeams.data ? (sourceTeams.data.Mode === CHOSEN ? sourceTeams.data.Teams.map(team => team.TeamID) : all.map(team => team.ID))
        : undefined;
    const byCondition = way !== "manual" && !edited;
    const chosen = everybody ? all.map(team => team.ID) : byCondition ? (marked ?? manual) : manual;
    const reading = list.isPending || (way === "rating" && (rating.isFetching || ranking.isFetching)) || (way === "part" && (sourceTeams.isFetching || tookPart.isFetching));

    function choose(next: Way) {
        // Leaving a condition keeps what it marked, now as the hand's own.
        if (next === "manual") {setManual(chosen); if (everybody) setEverybody(true);} else setEverybody(false);
        setWay(next); setEdited(false); setError("");
    }
    // A changed condition marks anew.
    function condition(update: () => void) {update(); setEdited(false); setEverybody(false); setError("");}
    function toggle(teamID: string, on: boolean) {
        setManual(on ? [...chosen, teamID] : chosen.filter(item => item !== teamID));
        setEverybody(false); setEdited(way !== "manual");
    }
    function toggleAll(on: boolean) {
        setEverybody(on); setManual([]); setWay("manual"); setEdited(false);
    }

    const places = new Map<string, RatingPreviewTeam>((way === "rating" ? ranking.data?.Teams ?? [] : []).map(team => [team.TeamID, team]));
    const tied = new Set((way === "rating" ? rating.data?.TiedAtBoundary ?? [] : []).map(team => team.TeamID));
    // By name («02» before «10»); by rating, in the rating's order.
    const rows = [...all].sort((a, b) => (places.get(a.ID)?.Place ?? Number.MAX_SAFE_INTEGER) - (places.get(b.ID)?.Place ?? Number.MAX_SAFE_INTEGER) || a.Name.localeCompare(b.Name, getLocale(), {numeric: true}))
        .filter(team => team.Name.toLowerCase().includes(search.trim().toLowerCase()));

    // The rating can still move while its part (or any part of the event) is not over.
    const source = sources.find(item => item.ID === from);
    const moving = way === "rating" && (source ? source.State !== "closed" : others.some(item => item.State === "open"));
    const numberError = way === "rating" && !numberValid ? t(rule === "top" ? "manage.stages.rating.topInvalid" : "manage.stages.rating.minInvalid") : "";
    const failed = way === "rating" ? rating.error ?? ranking.error : way === "part" ? (tookPartOnly ? tookPart.error : sourceTeams.error) : null;
    const failure = !failed ? "" : failed instanceof ManageApiError && errorDetailCode(failed.code) === ApiErrorCode.RatingPreviewInvalid ? t("manage.stages.rating.ruleInvalid") : apiErrorText(failed, t("manage.stages.rating.failed"));
    const noneChosen = !everybody && chosen.length === 0;

    async function save(confirmed = false) {
        if (saving) return;
        setSaving(true);
        setError("");
        try {
            const saved = everybody ? await setStageTeams(eventID, stage.ID, {Mode: EVERYBODY, TeamIDs: [], Confirm: confirmed})
                // Copied from another part: the server makes the list and writes down where it came from.
                : way === "part" && !edited ? await copyStageTeams(eventID, stage.ID, {FromPartID: chosenPart, TookPartOnly: tookPartOnly, Confirm: confirmed})
                : await setStageTeams(eventID, stage.ID, {Mode: CHOSEN, TeamIDs: chosen, Confirm: confirmed, ...(way === "rating" && !edited ? {ReasonCode: "top_of_rating"} : {})});
            queryClient.setQueryData(stageTeamsKey(eventID, stage.ID), saved);
            setConfirm(null);
            toast.success(t("manage.stages.teams.saved"));
            onClose();
        } catch (problem) {
            // The server asks for a confirmation when teams would lose a part that is open now.
            if (problem instanceof ManageApiError && problem.code === ApiErrorCode.StageTeamsConfirm) {
                const names = Array.isArray(problem.context?.names) ? problem.context.names.filter((name): name is string => typeof name === "string") : [];
                setConfirm({names, count: typeof problem.context?.teams === "number" ? problem.context.teams : names.length});
            } else {setConfirm(null); setError(apiErrorText(problem, t("manage.stages.teams.saveFailed")));}
        } finally {setSaving(false);}
    }

    function submit(event: FormEvent) {
        event.preventDefault();
        setTried(true);
        if (noneChosen || (byCondition && (numberError || reading || failed))) return;
        void save();
    }

    const name = partLabel(stage, others);
    // A part without a name is «Частина 2» everywhere; the title already says «частини», so it takes the number alone.
    const title = stage.Name ? t("manage.stages.teams.titleOf", {name}) : t("manage.stages.teams.titleNumber", {n: others.findIndex(item => item.ID === stage.ID) + 1});
    const listError = tried && noneChosen;
    return <ManageDialog open onOpenChange={next => {if (!next) onClose();}} title={title} description={t("manage.stages.teams.description")} size="md" onSubmit={submit}
            footer={<>
                <button type="button" className="ib-btn" onClick={onClose}>{t("common.cancel")}</button>
                <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
            </>}>
            {/* One height in every way of choosing: the list takes what the condition leaves. */}
            <div className="event-stage__window">
            {ways.length > 1 && <div className="event-manage-field"><span className="event-stage__label">{t("manage.stages.teams.way")}</span>
                <Seg<Way> label={t("manage.stages.teams.way")} value={way} options={ways} onChange={choose} /></div>}
            {way === "rating" && <div className="event-stage__condition">
                <div className="event-manage-field"><span className="event-stage__label">{t("manage.stages.rating.of")}</span>
                    <EventSelect ariaLabel={t("manage.stages.rating.of")} value={from} onValueChange={next => condition(() => setFrom(next))}
                        options={[{value: "event", label: t("manage.stages.rating.event")}, ...partOptions(sources, others)]} /></div>
                <div className="event-manage-field"><span className="event-stage__label">{t("manage.stages.rating.who")}</span>
                    <EventSelect ariaLabel={t("manage.stages.rating.who")} value={rule} onValueChange={next => condition(() => setRule(next as Rule))}
                        options={[{value: "top", label: t("manage.stages.rating.top")}, {value: "min", label: t("manage.stages.rating.min")}]} /></div>
                <div className="event-manage-field"><label className="event-stage__label" htmlFor={`${id}-number`}>{t(rule === "top" ? "manage.stages.rating.topLabel" : "manage.stages.rating.minLabel")}</label>
                    <span className="event-stage__unit">
                        <PlainNumberField id={`${id}-number`} decimal={rule === "min"} className="event-manage-input event-stage__number" value={rule === "top" ? top : minimum}
                            onValue={next => condition(() => (rule === "top" ? setTop : setMinimum)(next))} onBlur={() => {if (rule === "top" ? !top : !minimum) condition(() => (rule === "top" ? setTop("10") : setMinimum("50")));}}
                            aria-invalid={!!numberError || undefined} aria-describedby={numberError ? `${id}-number-error` : undefined} />
                        <span>{t(rule === "top" ? "manage.stages.rating.topUnit" : "manage.stages.rating.minUnit")}</span>
                    </span>
                    {numberError && <p id={`${id}-number-error`} className="event-manage-validation" role="alert">{numberError}</p>}
                </div>
            </div>}
            {way === "part" && <div className="event-stage__condition">
                <div className="event-manage-field"><span className="event-stage__label">{t("manage.stages.teams.part")}</span>
                    <EventSelect ariaLabel={t("manage.stages.teams.part")} value={chosenPart} options={partOptions(sources, others)} onValueChange={next => condition(() => setPart(next))} /></div>
                <EventCheckbox className="event-stage__took" checked={tookPartOnly} onCheckedChange={on => condition(() => setTookPartOnly(on))} label={t("manage.stages.teams.tookPartOnly")} />
            </div>}
            {moving && <p className="event-stage__lead">{t(source ? "manage.stages.rating.partRunning" : "manage.stages.rating.eventRunning")}</p>}
            {way === "rating" && rating.data?.ResultsFrozen && <p className="event-stage__lead">{t("manage.stages.rating.frozen")}</p>}
            {failure && <p className="event-manage-validation" role="alert">{failure}</p>}
            <div className="event-stage__team-pick">
                <div className="event-stage__team-head">
                    <EventCheckbox checked={everybody} onCheckedChange={toggleAll} label={t("manage.stages.teams.everybody")} />
                    {!list.isPending && <span className="event-stage__count" aria-live="polite">{t("manage.stages.teams.chosenCount", {count: chosen.length, total: all.length})}</span>}
                </div>
                {edited && !everybody && <p className="event-stage__lead">{t("manage.stages.teams.edited")} <button type="button" className="ib-link" onClick={() => setEdited(false)}>{t("manage.stages.teams.reapply")}</button></p>}
                {all.length > SEARCH_FROM && <div className="ib-input-wrap ib-input-wrap--search"><Search size={16} aria-hidden="true" />
                    <input className="ib-input" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t("manage.stages.teams.search")} aria-label={t("manage.stages.teams.search")} autoComplete="off" /></div>}
                <div className="event-stage__team-box" aria-invalid={listError || undefined}>
                    {reading ? <EventLoading compact />
                        : list.isError ? <EventLoadError compact message={t("manage.stages.teams.listFailed")} error={list.error} onRetry={() => void list.refetch()} />
                        : all.length === 0 ? <EmptyState kind="team" compact message={t("manage.stages.teams.none")} />
                        : rows.length === 0 ? <EmptyState kind="team" search compact message={t("manage.stages.teams.noMatch")} />
                        : <ul className="event-stage__team-list" aria-label={t("manage.stages.teams.list")}>{rows.map(team => {
                            const place = places.get(team.ID);
                            return <li key={team.ID}>
                                <EventCheckbox checked={chosen.includes(team.ID)} onCheckedChange={on => toggle(team.ID, on)} label={team.Name} />
                                {place && <span className="event-stage__team-rank">{t("manage.stages.rating.rank", {place: place.Place, rating: decimal(place.Rating)})}{tied.has(team.ID) && <> · {t("manage.stages.rating.tied")}</>}</span>}
                            </li>;
                        })}</ul>}
                </div>
                {listError && <p className="event-manage-validation" role="alert">{t("manage.stages.teams.noneChosen")}</p>}
            </div>
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
            </div>
            <ConfirmDialog open={confirm !== null} tone="danger" busy={saving} busyLabel={t("common.busy.saving")} onCancel={() => setConfirm(null)}
                title={t("manage.stages.teams.confirmTitle")} subject={name}
                description={confirm ? losingText(confirm.names, confirm.count) : ""}
                confirmLabel={t("manage.stages.teams.confirmAction")} onConfirm={() => void save(true)} />
        </ManageDialog>;
}
