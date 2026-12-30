import {getLocale} from "@/utils/language";
import type {LabStatus, ManageStand, StandStatus} from "@/api/manageLabs";
import {orderStands, standReasonLabel, standStatusLabel, standTeamName} from "./standStatus";
import {sortRows, type FilterSpec, type TableFilter, type TableSort} from "./tableFilterModel";
import {t} from "@/i18n/t";

// The stands list arrives whole, so search, filters and sorting run in the browser.

// Problems first when sorted ascending.
const statusOrder: StandStatus[] = ["failed", "creating", "not_deployed", "ready", "removed"];
const labStandStatus: Record<LabStatus, StandStatus> = {pending: "creating", ready: "ready", failed: "failed", removed: "removed"};

/** The teams' stands, problems first; the moderators' own stand is shown apart. */
export const teamStands = (stands: ManageStand[]): ManageStand[] => orderStands(stands).filter(stand => !stand.Moderators);
export const standRank = (stand: ManageStand): number => statusOrder.indexOf(stand.Status);

export function standFilterSpecs(stands: ManageStand[]): FilterSpec[] {
    const tasks = new Map(stands.flatMap(stand => stand.Labs.map(lab => [lab.ChallengeID, lab.ChallengeName || lab.ChallengeID.slice(0, 8)] as const)));
    return [
        {key: "status", label: t("manage.labs.column.status"), kind: "any", param: "status", options: statusOrder.map(value => ({value, label: standStatusLabel()[value]}))},
        {key: "task", label: t("manage.labs.filter.task"), kind: "one", param: "task", options: sortRows([...tasks], {key: "name", desc: false}, task => task[1]).map(([value, label]) => ({value, label}))},
    ];
}

// With a task chosen, the status filter speaks of that task's lab in the stand, not of the stand as a whole.
export function selectStands(stands: ManageStand[], search: string, filters: TableFilter[], sort: TableSort): ManageStand[] {
    const query = search.trim().toLocaleLowerCase(getLocale());
    const values = (key: string) => filters.flatMap(filter => filter.Key === key && filter.Op === "any" ? filter.Values : []);
    const statuses = values("status"), tasks = values("task");
    const rows = stands.filter(stand => {
        if (query && !standTeamName(stand).toLocaleLowerCase(getLocale()).includes(query)) return false;
        const labs = stand.Labs.filter(item => tasks.includes(item.ChallengeID));
        if (tasks.length && !labs.length) return false;
        return !statuses.length || (tasks.length ? labs.map(lab => labStandStatus[lab.Status]) : [stand.Status]).some(status => statuses.includes(status));
    });
    return sortRows(rows, sort, (stand, key) => key === "team" ? standTeamName(stand)
        : key === "status" ? statusOrder.indexOf(stand.Status)
            : key === "updated" ? stand.UpdatedAt ? Date.parse(stand.UpdatedAt) : null
                : key === "reason" ? stand.Status === "failed" && stand.Reason ? standReasonLabel(stand.Reason) : null
                    : null);
}
