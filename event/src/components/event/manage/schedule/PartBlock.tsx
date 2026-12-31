"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {useState} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {MoreHorizontal, TimerReset, CircleStop, Trash2, Users} from "lucide-react";
import {type ManageStage} from "@/api/manageStages";
import {ManageDateField} from "@/components/event/manage/ManageDateField";
import {HoverTooltip} from "@ui/controls/hover-tooltip";
import {useHasKey} from "@/components/event/manage/managerContext";
import {StageTeamsLine} from "@/components/event/manage/StageTeams";
import {EventSelect} from "@/components/ui/EventSelect";
import {useT} from "@/i18n/useT";
import {FixedValue, fixedDate} from "./FixedValue";
import {MAX_COUNTDOWN_SECONDS, partLocks, START_BY_BUTTON, START_BY_SCHEDULE, type PartDraft, type ScheduleErrors} from "./scheduleModel";

export type PartAction = "extend" | "close" | "delete";

// One part of the event is one row; the column names stand once above the rows, so each label here shows only on a narrow screen.
export function PartBlock({eventID, n, part, stage, stages, last, only, errors, windows, canManage, onChange, onAction}: {
    eventID: string; n: number; part: PartDraft; stage: ManageStage | undefined; stages: ManageStage[]; last: boolean; only: boolean;
    errors: ScheduleErrors; windows: {opens: {min?: string; max?: string}; closes: {min?: string; max?: string}}; canManage: boolean; onChange: (part: PartDraft) => void; onAction: (action: PartAction) => void;
}) {
    const t = useT()
    const has = useHasKey();
    const [choosingTeams, setChoosingTeams] = useState(false);
    const locks = partLocks(stage);
    // Teams are chosen only among several parts.
    const teamsShown = !!stage && stages.length > 1 && has("event.teams.read");
    const planned = part.StartMode === START_BY_BUTTON && !locks.start;
    const title = t("manage.stages.partN", {n});
    const id = `part-${part.key}`;
    const deletable = !only && (!stage || stage.State === "upcoming");
    const teamsEditable = teamsShown && canManage && has("event.teams.update") && stage.State !== "closed";
    // A part that is not saved yet has no teams to choose: the item stays in the menu and says what to do first.
    const teamsWait = !stage && !only && canManage && has("event.teams.read") && has("event.teams.update");
    const actions = [
        teamsEditable || teamsWait ? {action: "teams" as const, label: t("manage.stages.teams.label"), icon: Users, danger: false, waiting: teamsWait} : null,
        stage?.State === "open" && has("event.run.control") ? {action: "extend" as const, label: t("manage.stages.extend"), icon: TimerReset, danger: false} : null,
        stage?.State === "open" ? {action: "close" as const, label: t("manage.stages.closeNow"), icon: CircleStop, danger: true} : null,
        deletable ? {action: "delete" as const, label: t("manage.stages.delete"), icon: Trash2, danger: true} : null,
    ].filter(item => item !== null);

    const state = stage?.State === "open" ? <span className="ib-tag ib-tag--sm ib-tag--ok">{t("manage.stages.state.open")}</span>
        : stage?.State === "closed" ? <span className="ib-tag ib-tag--sm">{t("manage.stages.state.closed")}</span> : null;

    return <section className="event-time-part" aria-label={title}>
        <header className="event-time-part__head"><h3><span className="ib-sr">{title}</span><span aria-hidden="true">{n}</span></h3>{state}</header>
        <div className="event-manage-field"><div className="event-brand-field__head"><label htmlFor={`${id}-name`}>{t("manage.stages.name")}</label></div>
                    <input id={`${id}-name`} className="event-manage-input" value={part.Name} maxLength={100} disabled={!canManage} placeholder={t("manage.stages.optional")}
                        aria-invalid={!!errors[`${part.key}.Name`] || undefined} aria-describedby={errors[`${part.key}.Name`] ? `${id}-name-error` : undefined} onChange={event => onChange({...part, Name: event.target.value})} />
                    {errors[`${part.key}.Name`] && <p id={`${id}-name-error`} className="event-manage-validation" role="alert">{errors[`${part.key}.Name`]}</p>}
                </div>
        {locks.opens && stage ? <FixedValue id={`${id}-opens`} title={t("manage.stages.opens")} value={fixedDate(stage.OpensAt ?? "")} reason={t("manage.stages.openedLocked")} />
            : <ManageDateField id={`${id}-opens`} title={t(planned ? "manage.stages.plan.opens" : "manage.stages.opens")}
                value={part.OpensAt} {...windows.opens} required disabled={!canManage} error={errors[`${part.key}.OpensAt`]} onChange={OpensAt => onChange({...part, OpensAt})} />}
        {locks.closes && stage ? <FixedValue id={`${id}-closes`} title={t("manage.stages.closes")} value={fixedDate(stage.ClosesAt ?? "")} reason={t("manage.stages.closedLocked")} />
            : <ManageDateField id={`${id}-closes`} title={t(planned ? "manage.stages.plan.closes" : "manage.stages.closes")}
                value={part.ClosesAt} {...windows.closes} required={!last} allowClear={last} placeholder={last ? t("manage.stages.noEnd") : undefined} disabled={!canManage} error={errors[`${part.key}.ClosesAt`]} onChange={ClosesAt => onChange({...part, ClosesAt})} />}
        <div className="event-time-part__start">
            {locks.start ? <FixedValue id={`${id}-start`} title={t("manage.stages.start")} value={t(part.StartMode === START_BY_BUTTON ? "manage.stages.start.button" : "manage.stages.start.schedule")} reason={t("manage.stages.openedLocked")} />
                : <div className="event-manage-field"><span className="event-time__label">{t("manage.stages.start")}</span>
                    <div className="event-time-part__run">
                        <EventSelect ariaLabel={t("manage.stages.start")} value={String(part.StartMode)} disabled={!canManage} onValueChange={mode => onChange({...part, StartMode: Number(mode)})}
                            options={[{value: String(START_BY_SCHEDULE), label: t("manage.stages.start.schedule")}, {value: String(START_BY_BUTTON), label: t("manage.stages.start.button")}]} />
                        {/* The countdown the participants see after «Почати»: the number stands in words of its own. */}
                        {planned && <HoverTooltip text={t("manage.stages.countdownHelp")}><span className="event-time-part__how"><label htmlFor={`${id}-countdown`}>{t("manage.stages.countdown")}</label>
                            <PlainNumberField id={`${id}-countdown`} className="event-manage-input event-time-part__seconds" min={0} max={MAX_COUNTDOWN_SECONDS} step={1} value={Number.isFinite(part.Countdown) ? part.Countdown : ""} disabled={!canManage}
                                aria-invalid={!!errors[`${part.key}.Countdown`] || undefined} aria-describedby={errors[`${part.key}.Countdown`] ? `${id}-countdown-error` : undefined}
                                onChange={event => onChange({...part, Countdown: event.target.value === "" ? Number.NaN : Number(event.target.value)})} />
                            <span>{t("manage.stages.countdownUnit")}</span></span></HoverTooltip>}
                    </div>
                    {errors[`${part.key}.Countdown`] && <p id={`${id}-countdown-error`} className="event-manage-validation" role="alert">{errors[`${part.key}.Countdown`]}</p>}
                    {errors[`${part.key}.StartMode`] && <p className="event-manage-validation" role="alert">{errors[`${part.key}.StartMode`]}</p>}
                </div>}
        </div>
        <div className="event-manage-field"><span className="event-time__label">{t("manage.stages.after")}</span>
            <EventSelect ariaLabel={t("manage.stages.after")} value={part.KeepReadable ? "shown" : "hidden"} disabled={!canManage} onValueChange={after => onChange({...part, KeepReadable: after === "shown"})}
                options={[{value: "shown", label: t("manage.stages.after.shown")}, {value: "hidden", label: t("manage.stages.after.hidden")}]} />
        </div>
        <div className="event-time-part__actions">
            {canManage && actions.length > 0 && <DropdownMenu.Root>
                <DropdownMenu.Trigger className="ib-icon-btn" type="button" aria-label={t("manage.stages.actionsAria", {n})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                    {actions.map(item => "waiting" in item && item.waiting
                        // Not `disabled`: the keyboard still reaches it, and its bubble says why it waits.
                        ? <HoverTooltip key={item.action} text={t("manage.stages.teams.saveFirst")} describe="always" tap className="event-time-part__why"><DropdownMenu.Item className="ib-listbox__opt event-time-part__waiting" aria-disabled="true" onSelect={event => event.preventDefault()}><item.icon size={16} aria-hidden="true" />{item.label}</DropdownMenu.Item></HoverTooltip>
                        : <DropdownMenu.Item key={item.action} className={`ib-listbox__opt${item.danger ? " event-time-part__danger" : ""}`} onSelect={() => item.action === "teams" ? setChoosingTeams(true) : onAction(item.action)}><item.icon size={16} aria-hidden="true" />{item.label}</DropdownMenu.Item>)}
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>}
        </div>
        {teamsShown && <div className="event-time-part__teams"><StageTeamsLine eventID={eventID} stage={stage} others={stages} canRead canEdit={!!teamsEditable} quiet editing={choosingTeams} onEditing={setChoosingTeams} /></div>}
    </section>;
}
