"use client";

import {useState} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {MoreHorizontal, Plus} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {addStaff, getStaff, removeStaff, type StaffItem, type StaffList} from "@/api/manageStaff";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {AddStaffDialog} from "./AddStaffDialog";
import {ChangeUntilDialog} from "./ChangeUntilDialog";
import {PassHeadDialog} from "./PassHeadDialog";
import {hasEnd, offeredRoles, roleLabel, untilText, whoOf} from "./staffModel";
import "./staff.css";

export const staffKey = (eventID: string) => ["event-management-staff", eventID];

// «Персонал»: who holds which role at the event, until when, and the invitations that wait. One list, one «Додати», a menu on a row.
export function StaffPage() {
    const {event} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const staff = useQuery({queryKey: staffKey(eventID), queryFn: () => getStaff(eventID), refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const [adding, setAdding] = useState(false);
    const [passing, setPassing] = useState(false);
    const [changing, setChanging] = useState<StaffItem | null>(null);
    const [removing, setRemoving] = useState<StaffItem | null>(null);
    const [removeBusy, setRemoveBusy] = useState(false);
    const [removeError, setRemoveError] = useState("");
    const [sending, setSending] = useState<string | null>(null);
    const list = staff.data;
    const roles = list ? offeredRoles(list) : [];
    const refresh = async () => {await queryClient.invalidateQueries({queryKey: staffKey(eventID), exact: true});};

    // The role is gone at once: a moderator reads the panel again with what is left, otherwise they leave it.
    function passed(kept: boolean) {
        setPassing(false);
        if (!kept) {window.location.assign("/"); return;}
        toast.success(t("manage.staff.head.passed"));
        void queryClient.invalidateQueries();
    }

    async function confirmRemove() {
        if (!removing || removeBusy) return;
        setRemoveBusy(true); setRemoveError("");
        try {
            await removeStaff(eventID, removing.ID);
            queryClient.setQueryData<StaffList>(staffKey(eventID), current => current && {...current, Items: current.Items.filter(item => item.ID !== removing.ID)});
            toast.success(removing.Kind === "invitation" ? t("manage.staff.withdrawn") : t("manage.staff.removed"));
            setRemoving(null);
            void refresh();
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

    const state = !list ? (staff.isError ? "error" : "loading") : list.Items.length === 0 ? "empty" : "ready";
    return <div className="event-manage-settings staff-page">
        <header className="event-manage-heading">
            <div><h1>{t("manage.staff.title")}</h1>{list?.JuryDecides && <p className="staff-note">{t("manage.staff.juryDecides")}</p>}</div>
            {list?.CanChange && roles.length > 0 && <button className="ib-btn ib-btn--primary" type="button" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" />{t("manage.staff.add")}</button>}
        </header>
        <ManageTable event={event} fit cards state={state} loadingLabel={t("manage.staff.loading")} emptyMessage={t("manage.staff.empty")} errorMessage={t("manage.staff.loadFailed")} error={staff.error} onRetry={() => void staff.refetch()} label={t("manage.staff.title")}
            head={<tr><th scope="col">{t("manage.staff.col.who")}</th><th scope="col">{t("manage.staff.col.role")}</th><th scope="col">{t("manage.staff.col.until")}</th><th scope="col" className="event-manage-table__actions-col"><span className="sr-only">{t("manage.staff.col.actions")}</span></th></tr>}>
            <tbody>{(list?.Items ?? []).map(item => {
                const who = whoOf(item);
                const canChange = !!list?.CanChange;
                const passable = !!list?.CanTransferHead && item.Self && item.Kind === "person" && item.Role === "event_owner";
                const menu = passable || (canChange && ((item.ChangeUntil && hasEnd(item.Role)) || item.Removable));
                return <tr key={item.ID}>
                    <td data-label={t("manage.staff.col.who")}><div className="staff-who"><strong>{who}</strong>
                        {item.Kind === "person" && item.Email && item.Email !== who && <small>{item.Email}</small>}
                        {item.Kind === "group" && <span className="ib-tag ib-tag--sm">{t("manage.staff.group")}</span>}
                        {item.Kind === "invitation" && (item.Expired ? <span className="ib-tag ib-tag--sm ib-tag--warn">{t("manage.staff.invitationExpired")}</span>
                            : item.Mailed ? <span className="ib-tag ib-tag--sm">{t("manage.staff.invited")}</span> : <span className="ib-tag ib-tag--sm ib-tag--warn">{t("manage.staff.notSent")}</span>)}
                        {canChange && item.Kind === "invitation" && item.Role !== "event_owner" && !item.Mailed && !item.Expired && <EventButton className="ib-btn ib-btn--sm" type="button" busy={sending === item.ID} busyLabel={t("common.busy.sending")} onClick={() => void resend(item)}>{t("manage.staff.resend")}</EventButton>}
                    </div></td>
                    <td data-label={t("manage.staff.col.role")}>{roleLabel(item.Role)}</td>
                    <td data-label={t("manage.staff.col.until")}>{item.Until ? <span className="staff-until">{untilText(item.Until)}{item.Expired && item.Kind !== "invitation" && <span className="ib-tag ib-tag--sm ib-tag--warn">{t("manage.staff.ended")}</span>}</span> : <span aria-label={t("manage.staff.noEnd")}>—</span>}</td>
                    <td className="event-manage-table__actions-col"><div className="event-manage-table__actions">
                        {menu && <DropdownMenu.Root>
                            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.staff.menu", {name: who})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
                            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                                {passable && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setPassing(true)}>{t("manage.staff.head.pass")}</DropdownMenu.Item>}
                                {item.ChangeUntil && hasEnd(item.Role) && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setChanging(item)}>{t("manage.staff.changeUntil")}</DropdownMenu.Item>}
                                {item.Removable && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => {setRemoveError(""); setRemoving(item);}}>{t(item.Kind === "invitation" ? "manage.staff.withdraw" : "manage.staff.remove")}</DropdownMenu.Item>}
                            </DropdownMenu.Content></DropdownMenu.Portal>
                        </DropdownMenu.Root>}
                    </div></td>
                </tr>;
            })}</tbody>
        </ManageTable>
        {adding && <AddStaffDialog eventID={eventID} roles={roles} onClose={() => setAdding(false)} onAdded={refresh} />}
        {passing && <PassHeadDialog eventID={eventID} onClose={() => setPassing(false)} onPassed={passed} onInvited={refresh} />}
        {changing && <ChangeUntilDialog eventID={eventID} item={changing} onClose={() => setChanging(null)} onChanged={refresh} />}
        <ConfirmDialog open={!!removing} onCancel={() => setRemoving(null)} tone="danger" title={t(removing?.Kind === "invitation" ? "manage.staff.withdrawTitle" : "manage.staff.removeTitle")}
            subject={removing ? <>{whoOf(removing)} · {roleLabel(removing.Role)}</> : undefined} description={removing?.Kind === "invitation" ? t("manage.staff.withdrawBody") : t("manage.staff.removeBody")}
            confirmLabel={t(removing?.Kind === "invitation" ? "manage.staff.withdraw" : "manage.staff.remove")} busyLabel={t("common.busy.removing")} busy={removeBusy} error={removeError || undefined} onConfirm={() => void confirmRemove()} />
    </div>;
}
