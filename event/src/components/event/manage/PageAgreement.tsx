"use client";

import type {GateWords, WordsField} from "./useGateWords";
import {CancelChanges} from "@ui/page/CancelChanges";
import {EventButton} from "@/components/ui/EventButton";
import {savedToast} from "@/components/ui/feedback";
import {useId, useRef, useState, type ReactNode} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {AlignCenter, AlignLeft, AlignRight, MoreHorizontal} from "lucide-react";
import {useInfiniteQuery, useQuery, useQueryClient} from "@tanstack/react-query";
import toast from "react-hot-toast";
import {useT} from "@/i18n/useT";
import {agreeAligns, getPageGate, getPageGatePeople, gatePersonStates, MAX_GATE_BUTTON, putPageGate, type AgreeAlign, type GatePersonState, type PageGate} from "@/api/managePageGates";
import {toastFailure} from "@/components/ui/toastApiError";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {EventSelect} from "@/components/ui/EventSelect";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventLoading} from "../EventLoading";
import {EventLoadError} from "../EventLoadError";
import {ManageDialog} from "./invites/ManageDialog";
import {FieldLabel} from "./PageBlockEditor";
import {ManageFieldHelp} from "./ManageFieldLabel";
import {closedBlocks, pageGateKey} from "./pageGate";
import {TasksClosingConfirm} from "./tasksClosing";
import {formatDateTime} from "@/utils/dateTime";
import {PanelGroup} from "./SidePanel";
import "./pageAgreement.css";

export type AgreeState = "waiting" | "agreed";

// The agreement in the settings of an organiser's page, apart from the page draft: the switch saves at once, the words
// of the button and its place by «Зберегти».
export function PageAgreement({eventID, pageID, words, canManage, running = false, empty = false, open = false, onWrite, onState}: {eventID: string; pageID: string; words: GateWords; canManage: boolean;
    // The event runs now: switching the agreement on is confirmed first.
    running?: boolean;
    // Everybody may read the page: guests see its text without the button.
    open?: boolean;
    // Which button the edited page shows: the one of the field the organiser is in.
    onState?: (state: AgreeState) => void;
    // Participants would see no text on the page; onWrite takes the organiser to where it is written.
    empty?: boolean; onWrite?: () => void}) {
    const t = useT();
    const queryClient = useQueryClient();
    const key = pageGateKey(eventID, pageID);
    const gate = useQuery({queryKey: key, queryFn: () => getPageGate(eventID, pageID), retry: false, refetchOnWindowFocus: false});
    // One save after another; a pending one never disables anything.
    const queue = useRef<Promise<void>>(Promise.resolve());
    const latest = useRef(0);
    const [people, setPeople] = useState(false);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    if (!gate.data) return null;
    const value = gate.data;
    const on = value.Blocks.length > 0;

    function save(blocks: string[]) {
        if (!canManage) return;
        const version = ++latest.current;
        const current = queryClient.getQueryData<PageGate>(key) ?? value;
        queryClient.setQueryData(key, {...current, Blocks: blocks});
        queue.current = queue.current.then(async () => {
            try {
                const stored = await putPageGate(eventID, pageID, blocks);
                savedToast(t, "saved.agreement");
                if (version === latest.current) queryClient.setQueryData<PageGate>(key, shown => ({...stored, Total: stored.Total ?? shown?.Total}));
            } catch (failure) {
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                if (version === latest.current) toastFailure(failure, t("manage.agreement.saveFailed"));
            }
        });
    }

    async function askAgain() {
        setBusy(true); setError("");
        try {
            await queue.current;
            const stored = await putPageGate(eventID, pageID, value.Blocks, true);
            queryClient.setQueryData<PageGate>(key, shown => ({...stored, Total: stored.Total ?? shown?.Total}));
            void queryClient.invalidateQueries({queryKey: [...key, "people"]});
            setAsking(false);
            toast.success(t("manage.agreement.asked"));
        } catch {setError(t("manage.agreement.saveFailed"));}
        finally {setBusy(false);}
    }

    return <AgreementGroup on={on} running={running} disabled={!canManage} onChange={checked => save(checked ? closedBlocks(value.Blocks) : [])}>
        {on && <>
            {open && <GuestsNote />}
            {empty && <p className="event-agreement__empty" role="alert">{t("manage.agreement.emptyPage")}{onWrite && canManage && <> <button type="button" className="event-agreement__count" onClick={onWrite}>{t("manage.agreement.write")}</button></>}</p>}
            <AgreementButton text={words.shown.AgreeText} agreed={words.shown.AgreedText} align={words.shown.AgreeAlign} disabled={!canManage} errors={words.errors} onChange={words.change} onAlign={align => words.change("AgreeAlign", align)} onState={onState} />
            {words.dirty && <div className="event-agreement__save">
                <CancelChanges dirty disabled={words.saving} onCancel={words.discard} />
                <EventButton className="ib-btn ib-btn--primary" type="button" busy={words.saving} busyLabel={t("common.busy.saving")} onClick={() => void words.save()}>{t("common.save")}</EventButton>
            </div>}
            <div className="event-agreement__row">
                {/* A server without the list of people sends no total: the count is then only said. */}
                {value.Total === undefined ? <span className="event-agreement__plain">{t("manage.agreement.agreed", {count: value.Confirmed})}</span>
                    : <button type="button" className="event-agreement__count" onClick={() => setPeople(true)}>{t("manage.agreement.agreedOf", {count: value.Confirmed, total: value.Total})}</button>}
                {canManage && <DropdownMenu.Root modal={false}>
                    <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.agreement.more")}><MoreHorizontal size={16} aria-hidden="true" /></DropdownMenu.Trigger>
                    <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={4} align="start" collisionPadding={8}>
                        <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => {setError(""); setAsking(true);}}>{t("manage.agreement.again")}</DropdownMenu.Item>
                    </DropdownMenu.Content></DropdownMenu.Portal>
                </DropdownMenu.Root>}
            </div>
        </>}
        <ConfirmDialog open={asking} onCancel={() => {if (!busy) setAsking(false);}} title={t("manage.agreement.againTitle")} description={t("manage.agreement.againBody")}
            confirmLabel={t("manage.agreement.again")} busyLabel={t("common.busy.saving")} busy={busy} error={error || undefined} onConfirm={() => void askAgain()} />
        {people && <AgreementPeople eventID={eventID} pageID={pageID} onClose={() => setPeople(false)} />}
    </AgreementGroup>;
}

// The button lives inside the event only: a page open to everybody shows its guests the text alone.
function GuestsNote() {
    const t = useT();
    return <p className="event-agreement__plain">{t("manage.agreement.guests")}</p>;
}

// The group «Participants' consent»: its switch stands on the line of its name; off, one sentence says what that means.
function AgreementGroup({on, running, disabled, note, onChange, children}: {on: boolean; running: boolean; disabled: boolean; note?: string; onChange: (on: boolean) => void; children: ReactNode}) {
    const t = useT();
    const [asking, setAsking] = useState(false);
    return <PanelGroup id="page-agreement" title={t("manage.agreement.group")} className="event-agreement" aside={<>
        <ManageFieldHelp title={t("manage.agreement.required")} help={t("manage.agreement.help")} />
        <EventSwitch checked={on} disabled={disabled} ariaLabel={t("manage.agreement.required")} onCheckedChange={next => { if (next && running) setAsking(true); else onChange(next); }} />
    </>}>
        <p className="event-agreement__plain">{on ? t("manage.agreement.on") : note ?? t("manage.agreement.off")}</p>
        {children}
        <TasksClosingConfirm open={asking} reason="consent" onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); onChange(true); }} />
    </PanelGroup>;
}

// The button at the foot of the page: its words before and after agreeing, and its place there.
function AgreementButton({text, agreed, align, disabled, errors, onChange, onAlign, onState}: {text: string; agreed: string; align: AgreeAlign; disabled: boolean; errors?: Partial<Record<WordsField, string>>;
    onChange: (field: WordsField, text: string) => void; onAlign: (align: AgreeAlign) => void; onState?: (state: AgreeState) => void}) {
    const t = useT();
    const id = useId();
    const words = (field: WordsField, value: string, label: string, help: string, placeholder: string, state: AgreeState) => {
        const error = errors?.[field];
        return <div className="event-manage-field">
            <FieldLabel htmlFor={`${id}-${field}`} label={label} help={help} />
            <input id={`${id}-${field}`} className={`event-manage-input${error ? " is-invalid" : ""}`} value={value} maxLength={MAX_GATE_BUTTON} disabled={disabled} placeholder={placeholder}
                aria-invalid={!!error} aria-describedby={error ? `${id}-${field}-error` : undefined} onFocus={() => onState?.(state)} onChange={event => onChange(field, event.target.value)} />
            {error && <p className="event-content-editor__field-error" id={`${id}-${field}-error`} role="alert">{error}</p>}
        </div>;
    };
    return <div className="event-agreement__button">
        {words("AgreeText", text, t("manage.agreement.button"), t("manage.agreement.buttonHelp"), t("challenges.confirm"), "waiting")}
        {words("AgreedText", agreed, t("manage.agreement.agreedButton"), t("manage.agreement.agreedButtonHelp"), t("challenges.agreed"), "agreed")}
        <div className="event-manage-field">
            <span className="event-agreement__label">{t("manage.agreement.place")}</span>
            <div className="ib-seg" role="group" aria-label={t("manage.agreement.place")}>{agreeAligns.map(value => {
                const Icon = {left: AlignLeft, center: AlignCenter, right: AlignRight}[value];
                return <button key={value} type="button" aria-pressed={align === value} aria-label={t(`manage.blocks.align.${value}`)} disabled={disabled} onClick={() => onAlign(value)}><Icon size={16} aria-hidden="true" /></button>;
            })}</div>
        </div>
    </div>;
}

// The same choice where there is nothing to save it to: a page not yet created (it is saved with the page), or a page
// participants never see (the note says why it cannot be chosen).
export function PageAgreementDraft({blocks, canManage, running = false, note, onChange, buttonText, onButtonText, agreedText, onAgreedText, align, onAlign, onState, open = false}: {open?: boolean; running?: boolean; blocks: string[]; canManage: boolean; note?: string; onChange: (blocks: string[]) => void; buttonText: string; onButtonText: (text: string) => void; agreedText: string; onAgreedText: (text: string) => void; align: AgreeAlign; onAlign: (align: AgreeAlign) => void; onState?: (state: AgreeState) => void}) {
    const disabled = !canManage || !!note;
    const on = !note && blocks.length > 0;
    return <AgreementGroup on={on} running={running} disabled={disabled} note={note} onChange={checked => onChange(checked ? closedBlocks(blocks) : [])}>
        {on && <>
            {open && <GuestsNote />}
            <AgreementButton text={buttonText} agreed={agreedText} align={align} disabled={disabled} onChange={(field, text) => (field === "AgreeText" ? onButtonText : onAgreedText)(text)} onAlign={onAlign} onState={onState} />
        </>}
    </AgreementGroup>;
}

// Who agreed and who has not yet.
function AgreementPeople({eventID, pageID, onClose}: {eventID: string; pageID: string; onClose: () => void}) {
    const t = useT();
    const [search, setSearch] = useState("");
    const [state, setState] = useState<GatePersonState | "">("");
    const list = useInfiniteQuery({
        queryKey: [...pageGateKey(eventID, pageID), "people", search.trim(), state],
        queryFn: ({pageParam}) => getPageGatePeople(eventID, pageID, search.trim(), state, pageParam),
        initialPageParam: null as string | null, getNextPageParam: page => page.NextCursor, placeholderData: previous => previous, retry: false, refetchOnWindowFocus: false,
    });
    const items = list.data?.pages.flatMap(page => page.Items) ?? [];
    const filtered = !!search.trim() || !!state;
    return <ManageDialog open onOpenChange={open => {if (!open) onClose();}} size="md" title={t("manage.agreement.people")}
        footer={<button className="ib-btn" type="button" onClick={onClose}>{t("common.close")}</button>}>
        <div className="event-agreement__tools">
            <input className="event-manage-input" type="search" aria-label={t("manage.agreement.search")} placeholder={t("manage.agreement.search")} value={search} onChange={change => setSearch(change.target.value)} />
            <EventSelect ariaLabel={t("manage.agreement.filter")} value={state || "all"} onValueChange={value => setState(value === "all" ? "" : value as GatePersonState)}
                options={[{value: "all", label: t("manage.agreement.state.all")}, ...gatePersonStates.map(value => ({value, label: t(`manage.agreement.state.${value}`)}))]} />
        </div>
        <div className="event-agreement__list">
            {list.isPending ? <EventLoading compact />
                : list.isError ? <EventLoadError compact message={t("manage.agreement.loadFailed")} error={list.error} onRetry={() => void list.refetch()} />
                : items.length === 0 ? <EmptyState picture={filtered ? "search" : "list"} message={t(filtered ? "manage.agreement.notFound" : "manage.agreement.empty")} />
                : <>
                    <ul>{items.map(person => <li key={person.UserID}>
                        <span><b>{person.Name.trim() || person.Email}</b>{person.TeamName && <small>{person.TeamName}</small>}</span>
                        <small className={person.State === "waiting" ? "is-waiting" : undefined}>{person.State === "agreed" && person.At ? formatDateTime(person.At) : t(`manage.agreement.state.${person.State}`)}</small>
                    </li>)}</ul>
                    {list.hasNextPage && <button type="button" className="ib-btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t("manage.agreement.showMore")}</button>}
                </>}
        </div>
    </ManageDialog>;
}
