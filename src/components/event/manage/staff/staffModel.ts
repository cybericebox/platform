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
export const hasEnd = (role: string) => !ROLES_WITHOUT_END.includes(role);

// The name of a row: the person's name, else the address, else the group.
export function whoOf(item: StaffItem): string {
    if (item.Kind === "group") return item.GroupName;
    const name = `${item.FirstName} ${item.LastName}`.trim();
    return name || item.Email;
}

const stamp = () => new Intl.DateTimeFormat(getLocale(), {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"});
export const untilText = (iso: string) => stamp().format(new Date(iso));
