import {getLocale} from "@/utils/language";
import {ROLES_WITHOUT_END, STAFF_ROLES, type StaffItem, type StaffList} from "@/api/manageStaff";
import {t} from "@/i18n/t";

// The roles the dialog offers: the ones this caller may give and that already act (so the page never offers what does not
// work, and needs no word about modes).
export function offeredRoles(list: StaffList): string[] {
    const open = new Set(list.Roles.filter(role => role.Grantable && role.Effect === "now").map(role => role.Role));
    return STAFF_ROLES.filter(role => open.has(role));
}

export const roleLabel = (role: string) => (STAFF_ROLES as readonly string[]).includes(role) || role === "event_owner" ? t(`manage.staff.roles.${role}`) : role;
// What a role may do, in a line; a role composed for the event has no words of ours.
export const roleHint = (role: string) => (STAFF_ROLES as readonly string[]).includes(role) || role === "event_owner" ? t(`manage.staff.roleHint.${role}`) : "";
export const hasEnd = (role: string) => !ROLES_WITHOUT_END.includes(role);

// The name a row has of its own: a person's or a group's; an invited address has none yet.
export const nameOf = (item: StaffItem) => item.Kind === "group" ? item.GroupName : `${item.FirstName} ${item.LastName}`.trim();
// How a row is called where one word must name it (menus, questions): its name, else its address.
export const whoOf = (item: StaffItem) => nameOf(item) || item.Email;

const stamp = () => new Intl.DateTimeFormat(getLocale(), {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"});
export const untilText = (iso: string) => stamp().format(new Date(iso));
