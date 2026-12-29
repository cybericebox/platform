"use client";

import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {useMemo, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {MoreHorizontal, TriangleAlert} from "lucide-react";
import {apiErrorText, ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {getManageGenericFormAnswers} from "@/api/manageFormResponses";
import {acceptDelivery, returnDelivery, waiveDelivery, type FormDelivery} from "@/api/manageRequirements";
import {loadPeople, PEOPLE_LIMIT} from "@/api/managePeople";
import {requirementStates, type RequirementState} from "@/api/requirements";
import {AnswersList} from "@/components/event/manage/FieldColumns";
import {formFields} from "@/components/event/manage/listColumns";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {ManageTable, useLocalPages} from "@/components/event/manage/ManageTable";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {toastFailure} from "@/components/ui/toastApiError";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {formatDateTime} from "@/utils/dateTime";
import {countStates, deadlineMatters, decisionsFor, MAX_REASON, reasonValid, stateTone, type DecisionAction} from "./requirementsModel";

import {deliveriesKey, useFormDeliveries} from "./useFormDeliveries";
export {deliveriesKey};

// The reason of a return or a waiver: required, with its error beside it (the server's 21333 lands here too).
function ReasonDialog({action, name, onClose, onSend}: {action: "return" | "waive"; name: string; onClose: () => void; onSend: (reason: string) => Promise<void>}) {
    const t = useT()
    const [reason, setReason] = useState("");
    const [touched, setTouched] = useState(false);
    const [saving, setSaving] = useState(false);
    const [fieldError, setFieldError] = useState("");
    const [error, setError] = useState("");
    const invalid = !reasonValid(reason);
    const shown = (touched && invalid ? t("manage.requirements.reason.invalid", {max: MAX_REASON}) : "") || fieldError;
    async function submit(event: React.FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (invalid || saving) return;
        setSaving(true); setFieldError(""); setError("");
        try {await onSend(reason.trim());}
        catch (failure) {
            if (failure instanceof ManageApiError && failure.code === ApiErrorCode.RequirementReasonInvalid) setFieldError(t("manage.requirements.reason.invalid", {max: MAX_REASON}));
            else setError(apiErrorText(failure, t("manage.requirements.decision.failed")));
        } finally {setSaving(false);}
    }
    return <ManageDialog open onOpenChange={next => {if (!next && !saving) onClose();}} title={t(`manage.requirements.${action}.title`)} subject={name} onSubmit={event => void submit(event)}
        footer={<><button type="button" className="ib-btn" onClick={onClose} disabled={saving}>{t("common.cancel")}</button>
            <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t(`manage.requirements.${action}.busy`)}>{t(`manage.requirements.${action}.confirm`)}</EventButton></>}>
        <div className="event-manage-field"><label htmlFor="requirement-reason">{t("manage.requirements.reason")}</label>
            <textarea id="requirement-reason" className="event-manage-input requirements-reason" rows={4} maxLength={MAX_REASON + 200} value={reason} disabled={saving} autoFocus
                aria-invalid={!!shown || undefined} aria-describedby={shown ? "requirement-reason-error" : undefined} onChange={event => {setReason(event.target.value); setFieldError("");}} />
            {shown && <p id="requirement-reason-error" className="event-manage-validation" role="alert">{shown}</p>}</div>
        {error && <p className="event-manage-validation" role="alert">{error}</p>}
    </ManageDialog>;
}

// The answer of one person (or of the member who answered for a team), read-only.
function AnswerDialog({eventID, formID, row, name, onClose}: {eventID: string; formID: string; row: FormDelivery; name: string; onClose: () => void}) {
    const t = useT()
    const answers = useQuery({queryKey: ["event-management-generic-form-answers", eventID, formID], queryFn: () => getManageGenericFormAnswers(eventID, formID), refetchOnWindowFocus: false});
    const author = row.AnsweredBy ?? row.UserID;
    const answer = answers.data?.find(item => item.UserID === author);
    return <ManageDialog open onOpenChange={next => {if (!next) onClose();}} title={t("manage.requirements.answers.title")} subject={name} footer={<button type="button" className="ib-btn" onClick={onClose}>{t("common.close")}</button>}>
        {answers.isPending ? <EventLoading compact />
            : answers.isError ? <EventLoadError compact message={t("manage.requirements.answers.loadFailed")} error={answers.error} onRetry={() => void answers.refetch()} />
            : answer ? <AnswersList fields={formFields(answer.Document.blocks)} answers={answer.Answers} erased={answer.ErasedAnswers ?? []} /> : <p className="event-stage__lead">{t("manage.requirements.answers.none")}</p>}
    </ManageDialog>;
}

// Who has answered and what the organiser decides. A requirement of a team has one row per team.
export function DeliveriesPanel({event, formID, canDecide, initialState}: {event: PublicEventInfo; formID: string; canDecide: boolean; initialState?: RequirementState}) {
    const t = useT()
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const key = deliveriesKey(eventID, formID);
    const signalled = useSignal(eventID, "deliveries", true, () => void queryClient.invalidateQueries({queryKey: key}));
    const list = useFormDeliveries(eventID, formID, {refetchInterval: signalled ? safetyPollMs : 30_000});
    const rows = list.query;
    const people = useQuery({queryKey: ["event-requirement-people", eventID], queryFn: () => loadPeople(eventID, true), refetchOnWindowFocus: false});
    const [state, setState] = useState<"all" | RequirementState>(initialState ?? "all");
    const [reasoning, setReasoning] = useState<{action: "return" | "waive"; row: FormDelivery} | null>(null);
    const [viewing, setViewing] = useState<FormDelivery | null>(null);
    const [busy, setBusy] = useState<string | null>(null);

    const names = useMemo(() => {
        const person = new Map((people.data?.participants ?? []).map(item => [item.UserID, item.DisplayName || item.Name || item.Email]));
        const team = new Map((people.data?.teams ?? []).map(item => [item.ID, item.Name]));
        return (row: FormDelivery) => row.TeamID ? `${team.get(row.TeamID) ?? "…"} · ${row.Members}` : person.get(row.UserID) ?? "…";
    }, [people.data]);
    const loaded = list.rows;
    const counts = useMemo(() => countStates(loaded ?? []), [loaded]);
    const shown = (loaded ?? []).filter(row => state === "all" || row.State === state);
    const paged = useLocalPages(event, shown);
    const [now] = useState(() => Date.now());
    const showDeadline = deadlineMatters(loaded ?? [], now);
    const refresh = () => queryClient.invalidateQueries({queryKey: key, exact: true});

    async function decide(action: DecisionAction, row: FormDelivery, reason = "") {
        if (action === "accept") {
            setBusy(row.UserID);
            try {await acceptDelivery(eventID, formID, row.UserID); toast.success(t("manage.requirements.accept.done"));}
            catch (failure) {toastFailure(failure, apiErrorText(failure, t("manage.requirements.decision.failed")));}
            finally {setBusy(null); void refresh();}
            return;
        }
        try {
            await (action === "return" ? returnDelivery : waiveDelivery)(eventID, formID, row.UserID, reason);
            toast.success(t(`manage.requirements.${action}.done`));
            setReasoning(null);
        } catch (failure) {
            // The state moved while the dialog was open: show the new one and say why nothing happened.
            if (failure instanceof ManageApiError && failure.code === ApiErrorCode.RequirementTransition) {setReasoning(null); toastFailure(failure, apiErrorText(failure, t("manage.requirements.decision.failed")));}
            else throw failure;
        } finally {void refresh();}
    }

    const done = (row: FormDelivery) => row.State === "accepted" || row.State === "waived" || row.State === "declined";
    const hasAnswer = (row: FormDelivery) => row.State === "submitted" || row.State === "accepted" || row.State === "returned";
    // Nothing found among the rows loaded so far is not "nobody": while the rest is on its way the block keeps loading.
    const tableState = rows.isPending ? "loading" : rows.isError && !rows.data ? "error" : shown.length === 0 ? (list.loadingRest ? "loading" : "empty") : "ready";
    return <>
        {people.data?.truncated && <div className="ib-banner ib-banner--warning" role="alert">
            <span className="ib-banner__icon"><TriangleAlert aria-hidden="true" /></span>
            <span className="ib-banner__text"><span className="ib-banner__title">{t("manage.requirements.namesTruncated", {count: PEOPLE_LIMIT})}</span></span>
        </div>}
        <ManageTable event={event} fit cards footer={paged.footer} state={tableState} loadingLabel={t("manage.requirements.deliveries.loading")} emptyMessage={t("manage.requirements.deliveries.empty")} emptyPicture="table" errorMessage={t("manage.requirements.deliveries.loadFailed")} error={rows.error} onRetry={() => void rows.refetch()} busy={list.loadingRest} label={t("manage.requirements.deliveries")}
            toolbar={<div className="requirements-toolbar">
                <EventSelect ariaLabel={t("manage.requirements.state")} value={state} options={[{value: "all", label: t("manage.requirements.state.all")}, ...requirementStates.filter(item => item !== "declined").map(item => ({value: item, label: list.complete ? `${t(`manage.requirements.state.${item}`)} · ${counts[item]}` : t(`manage.requirements.state.${item}`)}))]} onValueChange={next => setState(next as typeof state)} />
                {list.restFailed && <span className="requirements-reason-text" role="status">{t("manage.requirements.deliveries.restFailed", {count: loaded?.length ?? 0})} <button className="ib-btn ib-btn--sm" type="button" onClick={list.retryRest}>{t("common.retry")}</button></span>}
                {list.complete && counts.overdue > 0 && <span className="ib-tag ib-tag--sm ib-tag--warn">{t("manage.requirements.overdue", {count: counts.overdue})}</span>}
            </div>}
            head={<tr><th scope="col">{t("manage.requirements.col.who")}</th><th scope="col">{t("manage.requirements.col.state")}</th><th scope="col" className="event-manage-table__actions-col"><span className="sr-only">{t("manage.requirements.col.actions")}</span></th></tr>}>
            <tbody>{paged.shown.map(row => {
                const name = names(row);
                const actions = canDecide ? decisionsFor(row.State) : [];
                const reason = row.State === "returned" ? row.ReturnReason : row.State === "waived" ? row.WaiveReason : "";
                return <tr key={row.TeamID ?? row.UserID}>
                    <td data-label={t("manage.requirements.col.who")}>{hasAnswer(row) ? <button className="ib-link requirements-name" type="button" onClick={() => setViewing(row)} aria-label={t("manage.requirements.answers.open", {name})}>{name}</button> : name}</td>
                    <td data-label={t("manage.requirements.col.state")}><div className="requirements-state"><span className={`ib-tag ib-tag--sm ib-tag--${stateTone[row.State]}`}>{t(`manage.requirements.state.${row.State}`)}</span>{showDeadline && row.DeadlineAt && !done(row) && <small className="requirements-reason-text requirements-deadline">{t("manage.requirements.until", {date: formatDateTime(row.DeadlineAt)})}{row.Overdue && <span className="ib-tag ib-tag--sm ib-tag--warn">{t("manage.requirements.overdueOne")}</span>}</small>}{reason && <small className="requirements-reason-text">{reason}</small>}</div></td>
                    <td className={`event-manage-table__actions-col${actions.length > 0 && !actions.includes("accept") && !actions.includes("return") ? " requirements-menu-only" : ""}`}><div className="event-manage-table__actions">
                        {actions.includes("accept") && <EventButton className="ib-btn ib-btn--sm ib-btn--primary" type="button" busy={busy === row.UserID} busyLabel={t("manage.requirements.accept.busy")} onClick={() => void decide("accept", row)}>{t("manage.requirements.accept")}</EventButton>}
                        {actions.includes("return") && <button className="ib-btn ib-btn--sm" type="button" onClick={() => setReasoning({action: "return", row})}>{t("manage.requirements.return")}</button>}
                        {actions.includes("waive") && <DropdownMenu.Root>
                            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.requirements.menu", {name})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
                            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                                <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setReasoning({action: "waive", row})}>{t("manage.requirements.waive")}</DropdownMenu.Item>
                            </DropdownMenu.Content></DropdownMenu.Portal>
                        </DropdownMenu.Root>}
                    </div></td>
                </tr>;
            })}</tbody>
        </ManageTable>
        {reasoning && <ReasonDialog action={reasoning.action} name={names(reasoning.row)} onClose={() => setReasoning(null)} onSend={reason => decide(reasoning.action, reasoning.row, reason)} />}
        {viewing && <AnswerDialog eventID={eventID} formID={formID} row={viewing} name={names(viewing)} onClose={() => setViewing(null)} />}
    </>;
}
