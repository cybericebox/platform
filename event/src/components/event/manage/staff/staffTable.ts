import type {StaffItem} from "@/api/manageStaff";

export type StaffState = "group" | "invited" | "notSent" | "invitationExpired" | "ended" | null;

// Only what is not the normal case is said.
export function staffState(item: StaffItem): StaffState {
    if (item.Kind === "group") return "group";
    if (item.Kind === "invitation") return item.Expired ? "invitationExpired" : item.Mailed ? "invited" : "notSent";
    return item.Expired ? "ended" : null;
}
