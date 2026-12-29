"use client";

import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {ManageApiError, getManageConfig} from "@/api/manage";
import {loadTeams} from "@/api/managePeople";
import {formManageTeams, ROSTERS_CHANGED} from "@/api/manageTeams";
import {EventLoadError} from "@/components/event/EventLoadError";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {LoadingArea} from "@host/components/ui/spinner";
import {useT} from "@/i18n/useT";
import {useHasKey} from "../managerContext";

// «Зафіксувати склад»: what will be fixed, and whether teams outside the size limits are admitted with the rest.
export function FixRostersDialog({eventID, team, onClose, onDone}: {eventID: string; team?: {id: string; name: string}; onClose: () => void; onDone: () => Promise<void>}) {
    const t = useT()
    const has = useHasKey();
    const [admit, setAdmit] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    // Always asked anew: the question shows the numbers of this moment.
    const teams = useQuery({queryKey: ["event-people", eventID, "fix-rosters"], queryFn: () => loadTeams(eventID), gcTime: 0, refetchOnWindowFocus: false});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), enabled: has("event.settings.read"), retry: false, refetchOnWindowFocus: false});

    const open = (teams.data ?? []).filter(item => !item.Formed && !item.FormedAt && (!team || item.ID === team.id));
    const outside = open.filter(item => !item.Admitted);
    const reason = (item: (typeof open)[number]) => {
        const min = item.MinTeamSize ?? config.data?.MinTeamSize ?? 0;
        return item.MemberCount < min ? t("manage.people.fix.under", {team: item.Name, count: item.MemberCount, limit: min})
            : t("manage.people.fix.over", {team: item.Name, count: item.MemberCount, limit: config.data?.MaxTeamSize ?? 0});
    };
    // Nothing would happen: no open roster, or one team outside the limits with the box off.
    const nothing = !open.length || (!!team && outside.length > 0 && !admit);

    async function confirm() {
        setBusy(true); setError("");
        try {
            const result = await formManageTeams(eventID, {Teams: open.length, Outside: outside.map(item => item.ID), AdmitOutside: admit}, team?.id);
            toast.success(t(result.Skipped ? "manage.people.fix.doneSkipped" : "manage.people.fix.done", {fixed: result.Fixed, skipped: result.Skipped}));
            onClose();
            void onDone();
        } catch (failure) {
            if (failure instanceof ManageApiError && failure.code === ROSTERS_CHANGED) {
                setAdmit(false);
                await teams.refetch();
                setError(t("manage.people.fix.changed"));
            } else setError(apiErrorText(failure, t("manage.people.failed")));
        } finally {setBusy(false);}
    }

    return <ConfirmDialog open title={team ? t("manage.people.fix.titleOne", {team: team.name}) : t("manage.people.fix.title")}
        description={teams.data ? open.length ? t("manage.people.fix.body", {count: open.length}) : t("manage.people.fix.none") : undefined}
        confirmLabel={t("manage.people.fix.confirm")} busyLabel={t("manage.people.fix.busy")} busy={busy} disabled={!teams.data || nothing} error={error || undefined}
        onCancel={onClose} onConfirm={() => void confirm()}>
        {teams.isPending ? <LoadingArea compact className="h-16" />
            : teams.isError ? <EventLoadError compact message={t("manage.people.failed")} error={teams.error} onRetry={() => void teams.refetch()} />
            : outside.length > 0 && <div className="people-fix">
                <EventCheckbox checked={admit} onCheckedChange={setAdmit} disabled={busy} label={t("manage.people.fix.admit", {count: outside.length})} />
                <ul>{outside.map(item => <li key={item.ID}>{reason(item)}</li>)}</ul>
            </div>}
    </ConfirmDialog>;
}
