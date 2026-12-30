"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "../manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageConfig, getManageLifecycle} from "@/api/manage";
import {Plus} from "lucide-react";
import {useEffect, useState} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {PageMenu} from "@ui/page/PageMenu";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {useManager} from "@/components/event/manage/ManagerShell";
import {AttachExerciseDialog} from "./AttachExerciseDialog";
import {ExerciseAttachments, useReturnURL} from "./ExerciseAttachments";
import {exercisesAppURL} from "./attachmentModel";
import {exercisesOrigin} from "@/utils/origins";
import "./challengesManage.css";

export function ExercisesSection() {
    const t = useT()
    const {event, canManage} = useManager();
    const queryClient = useQueryClient();
    const returnURL = useReturnURL();
    const [stats, setStats] = useState(false);
    const [attachOpen, setAttachOpen] = useSessionDraftState("exercise-attachment-open", false, {dirty: () => false});
    const config = useQuery({queryKey: ["event-management-config", event.EventID], queryFn: () => getManageConfig(event.EventID), refetchOnWindowFocus: false});
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", event.EventID], queryFn: () => getManageLifecycle(event.EventID), refetchOnWindowFocus: false});

    // A link from a place that lacks a module arrives with the choice open.
    useEffect(() => {
        const url = new URL(window.location.href);
        if (!url.searchParams.has("add")) return;
        url.searchParams.delete("add");
        window.history.replaceState(window.history.state, "", url);
        if (canManage) setAttachOpen(true);
    }, [canManage, setAttachOpen]);

    return <div className="event-manage-settings event-challenge-manager ib-index event-table-bleed">
        <PageName>{t("manage.nav.exercises")}</PageName>
        <PageAction>
            <PageMenu label={t("manage.editor.draft.more")} items={[{key: "stats", label: t("manage.exercises.stats.toggle"), onSelect: () => setStats(true)}]} />
            {canManage && <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger className="ib-btn ib-btn--primary" type="button"><Plus size={16} aria-hidden="true" />{t("manage.people.add")}</DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                    <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setAttachOpen(true)}>{t("manage.exercises.attach")}</DropdownMenu.Item>
                    <DropdownMenu.Item className="ib-listbox__opt" asChild><a href={exercisesAppURL(exercisesOrigin, "new", {eventID: event.EventID, returnURL})}>{t("manage.exercises.create")}</a></DropdownMenu.Item>
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>}
        </PageAction>
        <ExerciseAttachments statsOpen={stats} onCloseStats={() => setStats(false)} />
        {canManage && config.data && <AttachExerciseDialog eventID={event.EventID} infrastructureAllowed={config.data.InfrastructureAllowed} published={!!lifecycle.data && lifecycle.data.Status !== "not_published"} categories={(config.data.BoardView ?? "list") !== "list"} open={attachOpen} onClose={() => setAttachOpen(false)}
            onAttached={() => Promise.all([
                queryClient.invalidateQueries({queryKey: ["event-exercise-attachments", event.EventID]}),
                queryClient.invalidateQueries({queryKey: ["event-exercise-boards", event.EventID]}),
                queryClient.invalidateQueries({queryKey: ["event-exercise-catalog", event.EventID]}),
            ])} />}
    </div>;
}
