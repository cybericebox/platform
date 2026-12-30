"use client";

import { useT } from "@/i18n/useT"
import {useMemo, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {MoreHorizontal, Plus} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {toast} from "react-hot-toast";
import type {FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import {localFacets, localPage, matchChoice, type LocalSpec} from "@ui/table/localList";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {apiErrorText} from "@/api/apiErrors";
import {shortDay} from "@ui/table/shortDate";
import {addStaff, getStaff, removeStaff, type StaffItem} from "@/api/manageStaff";
import {needSecondFactor} from "@/lib/secondFactorNeeded";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useWaitsSecondFactor} from "@/components/event/manage/managerContext";
import {PageAction, PageName} from "../PageLine";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {AddStaffDialog} from "./AddStaffDialog";
import {ChangeUntilDialog} from "./ChangeUntilDialog";
import {PassHeadDialog} from "./PassHeadDialog";
import {HoverTooltip} from "@ui/controls/hover-tooltip";
import {hasEnd, offeredRoles, nameOf, roleHint, roleLabel, untilText, whoOf} from "./staffModel";
import {staffState} from "./staffTable";
import "./staff.css";

export const staffKey = (eventID: string) => ["event-management-staff", eventID];

const COLUMNS = [{key: "who", width: 220}, {key: "email", width: 260}, {key: "role", width: 160}, {key: "until", width: 130}, {key: "state", width: 340}] as const;
// Only what is not the normal case is said: with nothing to say there is no column.
const QUIET = COLUMNS.slice(0, 4);

// «Персонал»: who holds which role at the event, until when, and the invitations that wait. One list, one «Додати», a menu on a row.
export function StaffPage() {
    const t = useT()
    const {event} = useManager();
    const waits = useWaitsSecondFactor();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const query = {queryKey: staffKey(eventID), queryFn: () => getStaff(eventID)};
    // What the caller may do; the rows of the table are the same answer.
    // The second factor is confirmed away from the page: coming back reads the list again, with its addresses.
    const staff = useQuery({...query, refetchOnWindowFocus: latest => latest.state.data?.NeedsSecondFactor ? "always" : false});
    // An answer just read is used again: a refresh asks the server once.
    const read = async () => (await queryClient.fetchQuery({...query, staleTime: 2000})).Items;
    const [adding, setAdding] = useState(false);
    const [passing, setPassing] = useState(false);
    const [changing, setChanging] = useState<StaffItem | null>(null);
    const [removing, setRemoving] = useState<StaffItem | null>(null);
    const [removeBusy, setRemoveBusy] = useState(false);
    const [removeError, setRemoveError] = useState("");
    const [sending, setSending] = useState<string | null>(null);
    const data = staff.data;
    const roles = data ? offeredRoles(data) : [];

    const spec: LocalSpec<StaffItem> = {
        search: item => `${whoOf(item)} ${item.Email} ${item.GroupName}`,
        sort: {who: whoOf, email: item => item.Email, role: item => roleLabel(item.Role), until: item => item.Until ?? "9999", state: item => staffState(item) ?? ""},
        match: {role: (item, cond) => matchChoice([item.Role], cond)},
    };
    const states = !!data?.Items.some(item => staffState(item));
    // Addresses are sent only to who may change the staff: without them there is no column, not a column of dashes.
    const addresses = !data || data.Items.some(item => item.Email);
    const roleNames = [...new Set((data?.Items ?? []).map(item => item.Role))].join(",");
    const defs = useMemo<FilterDef[]>(() => [{key: "role", label: t("manage.staff.col.role"), type: "choice", ops: ["in"], options: roleNames.split(",").filter(Boolean).map(role => ({value: role, label: roleLabel(role)}))}], [t, roleNames]);
    const list = useIndexList<StaffItem>({
        table: "event.staff", scope: eventID, columns: (states ? COLUMNS : QUIET).filter(column => addresses || column.key !== "email"), identity: "who", defs, defaultSort: {key: "who", dir: "asc"}, rowId: item => item.ID,
        fetch: async request => localPage(await read(), request, spec),
    });
    const refresh = async () => {await queryClient.invalidateQueries({queryKey: staffKey(eventID), exact: true}); list.reload();};

    // The former owner is out of the team at once: they leave the panel.
    function passed() {window.location.assign("/");}

    async function confirmRemove() {
        if (!removing || removeBusy) return;
        setRemoveBusy(true); setRemoveError("");
        try {
            await removeStaff(eventID, removing.ID);
            toast.success(removing.Kind === "invitation" ? t("manage.staff.withdrawn") : t("manage.staff.removed"));
            setRemoving(null);
            await refresh();
        } catch (failure) {setRemoveError(apiErrorText(failure, t("manage.staff.removeFailed")));}
        finally {setRemoveBusy(false);}
    }

    // An invitation whose letter did not go out: the same invitation again sends it.
    async function resend(item: StaffItem) {
        if (sending) return;
        setSending(item.ID);
        try {
            await addStaff(eventID, {Email: item.Email, Role: item.Role, Until: item.Until});
            toast.success(t("manage.staff.sent"));
            await refresh();
        } catch (failure) {toastFailure(failure, apiErrorText(failure, t("manage.staff.sendFailed")));}
        finally {setSending(null);}
    }

    const canChange = !!data?.CanChange;
    const columns: ColumnDef<StaffItem>[] = [
        {key: "who", label: t("manage.col.name"), sort: "who", width: 220, cell: item => <strong className="staff-who">{nameOf(item) || "—"}</strong>},
        {key: "email", label: t("manage.col.email"), sort: "email", width: 260, cell: item => item.Email || "—"},
        {key: "role", label: t("manage.staff.col.role"), sort: "role", width: 160, cell: item => roleHint(item.Role) ? <HoverTooltip text={roleHint(item.Role)} describe tap><span tabIndex={0}>{roleLabel(item.Role)}</span></HoverTooltip> : roleLabel(item.Role)},
        {key: "until", label: t("manage.staff.col.until"), sort: "until", width: 130, dim: true, cell: item => item.Until ? <time dateTime={item.Until} title={untilText(item.Until)}>{shortDay(item.Until)}</time> : <span className="staff-noend">{t("manage.staff.noEnd")}</span>},
        {key: "state", label: t("manage.staff.col.state"), sort: "state", width: 340, cell: item => {
            const note = staffState(item);
            return note && <div className="staff-state">
                <span className={`ib-tag ib-tag--sm${note === "group" || note === "invited" ? "" : " ib-tag--warn"}`}>{t(`manage.staff.${note}`)}</span>
                {canChange && item.Kind === "invitation" && item.Role !== "event_owner" && !item.Mailed && !item.Expired && <EventButton className="ib-btn ib-btn--sm" type="button" busy={sending === item.ID} busyLabel={t("common.busy.sending")} onClick={() => void resend(item)}>{t("manage.staff.resend")}</EventButton>}
            </div>;
        }},
    ];
    const menu = (item: StaffItem) => {
        // A right that waits for a second factor keeps its line in the menu: choosing it says what is missing.
        const passWaits = waits("event.owner.replace"), removeWaits = waits("event.staff.revoke");
        const passable = (!!data?.CanTransferHead || passWaits) && item.Self && item.Kind === "person" && item.Role === "event_owner";
        const changeable = canChange && item.ChangeUntil && hasEnd(item.Role);
        const removable = (canChange && item.Removable) || (removeWaits && !item.Self && item.Kind !== "group" && item.Role !== "event_owner");
        if (!passable && !changeable && !removable) return null;
        return <DropdownMenu.Root>
            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.staff.menu", {name: whoOf(item)})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                {passable && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => passWaits ? needSecondFactor() : setPassing(true)}>{t("manage.staff.head.pass")}</DropdownMenu.Item>}
                {changeable && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setChanging(item)}>{t("manage.staff.changeUntil")}</DropdownMenu.Item>}
                {removable && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => {if (removeWaits) {needSecondFactor(); return;} setRemoveError(""); setRemoving(item);}}>{t(item.Kind === "invitation" ? "manage.staff.withdraw" : "manage.staff.remove")}</DropdownMenu.Item>}
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>;
    };

    return <div className="event-manage-settings staff-page ib-index event-table-bleed">
        <PageName>{t("manage.staff.title")}</PageName>
        {/* A right that waits for a second factor keeps its button: it says what is missing. */}
        {(data?.NeedsSecondFactor || (canChange && roles.length > 0)) && <PageAction><button className="ib-btn ib-btn--primary" type="button" onClick={() => data?.NeedsSecondFactor ? needSecondFactor() : setAdding(true)}><Plus size={16} aria-hidden="true" />{t("manage.staff.add")}</button></PageAction>}
        {data?.JuryDecides && <p className="staff-note">{t("manage.staff.juryDecides")}</p>}
        <IndexTable<StaffItem> bare ownCards list={list} columns={columns.filter(column => (states || column.key !== "state") && (addresses || column.key !== "email"))} identity="who" title={t("manage.staff.title")} rowId={item => item.ID} rowLabel={whoOf} defs={defs}
            facets={async (def, others) => localFacets(await read(), def, others, spec)}
            searchLabel={t("manage.staff.search")} emptyLabel={t("manage.staff.notFound")} emptyInitialLabel={t("manage.staff.empty")} errorLabel={t("manage.staff.loadFailed")} actionsLabel={t("manage.staff.col.actions")} actionsWidth={56} rowActions={menu}
            />
        {adding && <AddStaffDialog eventID={eventID} roles={roles} onClose={() => setAdding(false)} onAdded={refresh} />}
        {passing && <PassHeadDialog eventID={eventID} ownerEmail={data?.Items.find(item => item.Self && item.Role === "event_owner")?.Email ?? ""} onClose={() => setPassing(false)} onPassed={passed} onInvited={refresh} />}
        {changing && <ChangeUntilDialog eventID={eventID} item={changing} onClose={() => setChanging(null)} onChanged={refresh} />}
        <ConfirmDialog open={!!removing} onCancel={() => setRemoving(null)} tone="danger" title={t(removing?.Kind === "invitation" ? "manage.staff.withdrawTitle" : "manage.staff.removeTitle")}
            subject={removing ? <>{whoOf(removing)} · {roleLabel(removing.Role)}</> : undefined} description={removing?.Kind === "invitation" ? t("manage.staff.withdrawBody") : t("manage.staff.removeBody")}
            confirmLabel={t(removing?.Kind === "invitation" ? "manage.staff.withdraw" : "manage.staff.remove")} busyLabel={t("common.busy.removing")} busy={removeBusy} error={removeError || undefined} onConfirm={() => void confirmRemove()} />
    </div>;
}
