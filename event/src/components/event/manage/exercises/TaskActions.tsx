"use client";

import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {Ban, MoreHorizontal, RotateCcw, TriangleAlert} from "lucide-react";
import {listCorrections, type CorrectionKind} from "@/api/manageCorrections";
import {QuestionCorrectionDialog} from "@/components/event/manage/corrections/QuestionCorrectionDialog";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {useT} from "@/i18n/useT";
import {WrongMarkDialog} from "./taskWrongMark";

/**
 * «⋯» of one task: what can still be done to it while the event goes on. Each action is offered only where it can be
 * applied: a withdrawn task is not withdrawn twice, and only a withdrawal can be taken back. A theory task has no
 * answer to withdraw; any task can be marked as wrong.
 */
export function TaskActions({eventID, attachmentID, challengeID, name, practice, marked, onUnmark}: {
    eventID: string; attachmentID: string; challengeID: string; name: string; practice: boolean; marked: boolean; onUnmark: () => void;
}) {
    const t = useT()
    const [open, setOpen] = useState(false);
    const [kind, setKind] = useState<CorrectionKind | null>(null);
    const [marking, setMarking] = useState(false);
    const history = useQuery({queryKey: ["event-question-corrections", eventID, challengeID], queryFn: () => listCorrections(eventID, challengeID), enabled: open && practice, retry: false, refetchOnWindowFocus: false});
    const withdrawn = (history.data ?? []).some(item => item.Standing && item.Kind === "withdraw");
    const action = withdrawn
        ? {kind: "undo" as const, label: t("manage.challenges.task.unwithdraw"), icon: RotateCcw}
        : {kind: "withdraw" as const, label: t("manage.corrections.kind.withdraw"), icon: Ban};
    return <>
        <DropdownMenu.Root open={open} onOpenChange={setOpen}>
            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm event-task__action" type="button" aria-label={t("manage.challenges.task.more", {name})}><MoreHorizontal size={16} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-set-menu" sideOffset={6} align="end" collisionPadding={16}>
                {!practice ? null : history.isPending ? <EventLoading compact />
                    : history.isError ? <EventLoadError compact message={t("manage.corrections.historyFailed")} error={history.error} onRetry={() => void history.refetch()} />
                    : <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setKind(action.kind)}><action.icon size={16} aria-hidden="true" /><span>{action.label}</span></DropdownMenu.Item>}
                <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => marked ? onUnmark() : setMarking(true)}><TriangleAlert size={16} aria-hidden="true" /><span>{t(marked ? "manage.challenges.task.wrong.unmark" : "manage.challenges.task.wrong.mark")}</span></DropdownMenu.Item>
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>
        {kind && <QuestionCorrectionDialog kind={kind} eventID={eventID} challengeID={challengeID} challengeName={name} open onClose={() => setKind(null)} />}
        {marking && <WrongMarkDialog eventID={eventID} attachmentID={attachmentID} challengeID={challengeID} name={name} onClose={() => setMarking(false)} />}
    </>;
}
