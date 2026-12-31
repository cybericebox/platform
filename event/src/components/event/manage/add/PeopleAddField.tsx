"use client";

import {useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent} from "react";
import * as Popover from "@radix-ui/react-popover";
import {lookupPeople, type PersonHint} from "@ui/people/lookup";
import {EmptySign} from "@ui/controls/empty-sign";
import {FIELD_GAP, FIELD_POPUP} from "@ui/controls/popup";
import {CheckChoice} from "@ui/table/dot-choice";
import {LoadingArea} from "@host/components/ui/spinner";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {useT} from "@/i18n/useT";
import {addressSeparator, splitAddresses} from "../invites/emailChips";
import {isValidEmail, normalizeEmail} from "../invites/inviteCsv";
import {addPeople, fromAddresses, fromHit, type AddPerson} from "./addModel";

type Found = AddPerson & {inTeam?: string};

// One field for people: an address (or a pasted list of them) is added as typed; a part of a name shows who fits, with a
// checkbox each. The added ones stand in the list under the field, which the window draws.
export function PeopleAddField({id, draftSlot, people, onChange, onTyped, members, blocked, autoFocus, disabled, placeholder, describedBy, invalid}: {
    id: string;
    draftSlot: string;
    people: AddPerson[];
    onChange: (people: AddPerson[]) => void;
    /** What stands in the field and is not added yet: a complete address there already counts. */
    onTyped: (text: string) => void;
    /** The participants of the event who fit the text. */
    members?: (query: string) => Promise<Found[]>;
    /** Why a found person cannot be chosen. */
    blocked?: (person: Found) => string | undefined;
    autoFocus?: boolean;
    disabled?: boolean;
    placeholder: string;
    describedBy?: string;
    invalid?: boolean;
}) {
    const t = useT()
    const [text, setText] = useSessionDraftState(draftSlot, "", {open: true});
    const [found, setFound] = useState<{query: string; items: Found[]; failure: "closed" | "failed" | null} | null>(null);
    const [dismissed, setDismissed] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const query = text.trim();
    // An address is added as it is; the search is for names.
    const open = !disabled && !dismissed && query.length >= 2 && !query.includes("@");
    useEffect(() => {onTyped(query);}, [query]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!open) return;
        let active = true;
        const timer = setTimeout(() => {
            // The people of the event first; the search of the platform fails on its own, without hiding them.
            const own = members ? members(query).catch(() => []) : Promise.resolve([] as Found[]);
            const others = lookupPeople(query).then(hits => ({hits, failure: null as "closed" | "failed" | null})).catch(failure => ({hits: [] as PersonHint[], failure: ((failure as {status?: number}).status === 403 ? "closed" : "failed") as "closed" | "failed"}));
            void Promise.all([own, others]).then(([mine, {hits, failure}]) => {
                if (active) setFound({query, items: [...mine, ...hits.filter(hit => !mine.some(person => person.userID === hit.ID)).map(fromHit)], failure});
            });
        }, 250);
        return () => {active = false; clearTimeout(timer);};
    }, [open, query]); // eslint-disable-line react-hooks/exhaustive-deps

    function commit(value: string) {
        const addresses = splitAddresses(value);
        if (addresses.length) onChange(addPeople(people, fromAddresses(addresses)));
    }
    function change(value: string) {
        setDismissed(false);
        const parts = value.split(addressSeparator);
        // A space belongs to a name («Ігор Мельник»): it ends an entry only after an address.
        if (parts.length > 1 && parts.slice(0, -1).every(part => !part || part.includes("@"))) {
            commit(parts.slice(0, -1).join(" "));
            setText(parts[parts.length - 1]);
        } else setText(value);
    }
    function keyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key !== "Enter" || !query) return;
        event.preventDefault();
        if (query.includes("@")) {commit(query); setText("");}
    }
    function paste(event: ClipboardEvent<HTMLInputElement>) {
        const value = event.clipboardData.getData("text");
        if (!value.includes("@") || !addressSeparator.test(value.trim())) return;
        event.preventDefault();
        commit(`${text} ${value}`);
        setText("");
    }
    function toggle(item: Found) {
        if (blocked?.(item)) return;
        const found: AddPerson = {...item};
        delete (found as Found).inTeam;
        onChange(people.some(person => person.key === found.key) ? people.filter(person => person.key !== found.key) : addPeople(people, [found]));
    }

    const ready = found?.query === query;
    return <div ref={box} onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget)) {setDismissed(true); if (isValidEmail(normalizeEmail(query))) {commit(query); setText("");}}}}>
        <Popover.Root open={open} onOpenChange={next => {if (!next) setDismissed(true);}}>
            <Popover.Anchor asChild><div><input id={id} className="ib-input" autoFocus={autoFocus} type="text" autoComplete="off" value={text} disabled={disabled} placeholder={placeholder} aria-describedby={describedBy} aria-invalid={invalid || undefined}
                onChange={event => change(event.target.value)} onFocus={() => setDismissed(false)} onKeyDown={keyDown} onPaste={paste} /></div></Popover.Anchor>
            <Popover.Content role="presentation" align="start" sideOffset={FIELD_GAP} collisionPadding={8} onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
                onInteractOutside={event => {if (box.current?.contains(event.target as Node)) event.preventDefault();}}
                className={`z-(--ib-z-popover,80) max-h-[min(18rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] overflow-y-auto p-1 ${FIELD_POPUP}`}>
                {!ready ? <LoadingArea compact className="h-24" />
                    : found.items.length === 0 ? <EmptySign search kind="person" className="py-5" title={t(found.failure === "closed" ? "manage.add.searchClosed" : found.failure ? "ui.person.failed" : "ui.person.nobody")} hint={found.failure ? undefined : t("ui.person.hint")} />
                    : <ul aria-label={t("ui.person.found")}>{found.items.map(item => <li key={item.key}><CheckChoice checked={people.some(person => person.key === item.key)} disabled={!!blocked?.(item)} onPick={() => toggle(item)}
                        label={<><span className="block truncate">{item.name}</span><span className="block truncate text-xs text-(--ib-dim)">{[item.name === item.hint ? "" : item.hint, blocked?.(item) ?? (item.member ? t("manage.add.member") : "")].filter(Boolean).join(" · ")}</span></>} /></li>)}</ul>}
                {ready && found.failure === "closed" && found.items.length > 0 && <p className="px-2 py-1.5 text-xs text-(--ib-dim)">{t("manage.add.searchClosed")}</p>}
            </Popover.Content>
        </Popover.Root>
    </div>;
}
