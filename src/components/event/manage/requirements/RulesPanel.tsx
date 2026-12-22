"use client";

import {useState} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {Plus} from "lucide-react";
import {apiErrorText, ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {getAssignmentImpact, getFormAssignments, setAssignmentBlocks, type FormAssignment, type RequirementImpact} from "@/api/manageRequirements";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
const shortDate = (value: string) => new Intl.DateTimeFormat("uk-UA", {day: "numeric", month: "short"}).format(new Date(value));
import {RuleDialog} from "./RuleDialog";

export const assignmentsKey = (eventID: string, formID: string) => ["event-management-form-assignments", eventID, formID];

type Confirm = {assignment: FormAssignment; impact: RequirementImpact; changed: boolean} | null;

function ruleTitle(assignment: FormAssignment): string {
    const {Trigger, Audience} = assignment.Rule;
    const who = Audience.kind === "teams_below_size" ? t("manage.requirements.audience.teams_below_size.with", {count: Audience.below_size ?? 0}) : t(`manage.requirements.audience.${Audience.kind}`);
    return `${t(`manage.requirements.trigger.${Trigger}`)} · ${who}`;
}

// The rules of a requirement: when it appears, for whom, what it holds back. Switching the gates on shows what it would stop.
export function RulesPanel({eventID, formID, canManage, running, teamEvent, onChanged}: {eventID: string; formID: string; canManage: boolean; running: boolean; teamEvent: boolean; onChanged: () => void}) {
    const queryClient = useQueryClient();
    const key = assignmentsKey(eventID, formID);
    const rules = useQuery({queryKey: key, queryFn: () => getFormAssignments(eventID, formID), refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const [adding, setAdding] = useState(false);
    const [checking, setChecking] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<Confirm>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const replace = (saved: FormAssignment) => queryClient.setQueryData<FormAssignment[]>(key, current => current?.map(item => item.ID === saved.ID ? saved : item));

    async function switchOn(assignment: FormAssignment) {
        if (checking) return;
        setChecking(assignment.ID);
        try {
            const impact = await getAssignmentImpact(eventID, formID, assignment.ID);
            setError("");
            setConfirm({assignment, impact, changed: false});
        } catch (failure) {toastFailure(failure, apiErrorText(failure, t("manage.requirements.blocks.impactFailed")));}
        finally {setChecking(null);}
    }

    async function switchOff(assignment: FormAssignment) {
        // Optimistic: the choice shows at once, a failure puts it back.
        const before = assignment;
        replace({...assignment, BlocksEnabled: false, BlocksNow: false});
        try {
            replace(await setAssignmentBlocks(eventID, formID, assignment.ID, false, 0));
            onChanged();
        } catch (failure) {
            replace(before);
            toastFailure(failure, apiErrorText(failure, t("manage.requirements.blocks.failed")));
        }
    }

    async function confirmOn() {
        if (!confirm || busy) return;
        setBusy(true); setError("");
        try {
            replace(await setAssignmentBlocks(eventID, formID, confirm.assignment.ID, true, confirm.impact.People));
            setConfirm(null);
            onChanged();
        } catch (failure) {
            // The people changed since the impact was read: show the numbers now and ask again.
            if (failure instanceof ManageApiError && failure.code === ApiErrorCode.RequirementImpactChanged) {
                const people = Number(failure.context?.people), teams = Number(failure.context?.teams);
                if (Number.isFinite(people) && Number.isFinite(teams)) setConfirm({assignment: confirm.assignment, impact: {People: people, Teams: teams}, changed: true});
                else setError(apiErrorText(failure, t("manage.requirements.blocks.failed")));
            } else setError(apiErrorText(failure, t("manage.requirements.blocks.failed")));
        } finally {setBusy(false);}
    }

    return <section className="event-manage-section requirements-rules" aria-labelledby="requirements-rules-title">
        <div className="event-manage-section__head requirements-head"><h2 id="requirements-rules-title">{t("manage.requirements.rules")}</h2>
            {canManage && <button className="ib-btn" type="button" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" />{t("manage.requirements.rule.new")}</button>}</div>
        {rules.isPending ? <div className="requirements-fill"><EventLoading compact /></div>
            : rules.isError && !rules.data ? <div className="requirements-fill"><EventLoadError compact message={t("manage.requirements.rules.loadFailed")} error={rules.error} onRetry={() => void rules.refetch()} /></div>
            : rules.data.length === 0 ? <div className="requirements-fill"><EmptyState compact message={t("manage.requirements.rules.empty")} /></div>
            : <ul className="requirements-list">{rules.data.map(assignment => {
                const rule = assignment.Rule;
                return <li key={assignment.ID} className="requirements-rule">
                    <div className="requirements-rule__main">
                        <strong>{ruleTitle(assignment)}</strong>
                        <div className="requirements-rule__tags">
                            {rule.Gates.map(gate => <span key={gate} className="ib-tag ib-tag--sm">{t(`manage.requirements.gate.${gate}`)}</span>)}
                            {rule.Review === "organiser" && <span className="ib-tag ib-tag--sm">{t("manage.requirements.review.organiser")}</span>}
                            {rule.Subject === "team" && <span className="ib-tag ib-tag--sm">{t("manage.requirements.subject.team")}</span>}
                            {rule.Deadline && <span className="ib-tag ib-tag--sm">{t(rule.AfterDeadline === "block" ? "manage.requirements.deadline.block" : "manage.requirements.deadline.mark", {date: shortDate(rule.Deadline)})}</span>}
                        </div>
                    </div>
                    {rule.Gates.length > 0 && <EventSwitch className="event-manage-form__switch" checked={assignment.BlocksEnabled} disabled={!canManage || checking === assignment.ID} label={t("manage.requirements.blocks")}
                        onCheckedChange={on => void (on ? switchOn(assignment) : switchOff(assignment))} />}
                </li>;
            })}</ul>}
        {adding && <RuleDialog eventID={eventID} formID={formID} running={running} teamEvent={teamEvent} onClose={() => setAdding(false)} onCreated={async () => {await queryClient.invalidateQueries({queryKey: key, exact: true}); onChanged();}} />}
        <ConfirmDialog open={confirm !== null} busy={busy} busyLabel={t("common.busy.saving")} error={error || undefined} onCancel={() => setConfirm(null)}
            title={t("manage.requirements.blocks.title")} description={confirm ? t(confirm.changed ? "manage.requirements.blocks.changed" : "manage.requirements.blocks.impact", {people: confirm.impact.People, teams: confirm.impact.Teams}) : ""}
            confirmLabel={t("manage.requirements.blocks.confirm")} onConfirm={() => void confirmOn()} />
    </section>;
}
