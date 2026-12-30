import {useQuery} from "@tanstack/react-query";
import {getManageConfig, getManageContent, getManageLifecycle, getManagePages} from "@/api/manage";
import {getEventExerciseAttachments} from "@/api/manageChallenges";
import {getManageResources} from "@/api/manageResources";
import {useBoardSets} from "../exercises/useBoardSets";
import {getEventMailSettings} from "@/api/manageMail";
import {getStaff} from "@/api/manageStaff";
import {buildSetupSteps, summarizeSetup, type SetupStep, type SetupSummary} from "./setupModel";

// The setup state of an event, read from the same queries the manage pages use.
// It is null until everything has answered; a part that failed only drops its step.
// withHints also reads the tasks of every set and the staff (the checklist page only; the top bar skips that load).
// logo: whether the event has its own logo, from the public information the caller holds.
export function useSetup(eventID: string, withHints = false, logo?: boolean): {steps: SetupStep[]; summary: SetupSummary} | null {
    const options = {refetchOnWindowFocus: false};
    // The optional parts only drop their step on failure, so the checklist never waits for their retries.
    const optional = {...options, retry: false};
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), ...options});
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), ...options});
    const attachments = useQuery({queryKey: ["event-exercise-attachments", eventID], queryFn: () => getEventExerciseAttachments(eventID), ...optional});
    const content = useQuery({queryKey: ["event-management-content", eventID], queryFn: () => getManageContent(eventID), ...optional});
    const pages = useQuery({queryKey: ["event-management-pages", eventID], queryFn: () => getManagePages(eventID), enabled: withHints, ...optional});
    const mail = useQuery({queryKey: ["event-manage-mail", eventID], queryFn: () => getEventMailSettings(eventID), ...optional});
    const infrastructure = !!config.data?.InfrastructureAllowed && (attachments.data ?? []).some(item => item.Status === 0 && item.Infrastructure);
    // A failed or missing reservation read only drops its step.
    const resources = useQuery({queryKey: ["event-management-resources", eventID], queryFn: () => getManageResources(eventID), enabled: infrastructure, ...optional});
    // Not every role may read the staff: the step is then left out.
    const staff = useQuery({queryKey: ["event-management-staff", eventID], queryFn: () => getStaff(eventID), enabled: withHints, ...optional});
    const board = useBoardSets(eventID, {enabled: withHints});
    if (!config.data || !lifecycle.data) return null;
    if ([attachments, content, mail].some(query => query.isPending)) return null;
    if (infrastructure && resources.isPending) return null;
    // Without the list of sets their boards are never asked for: the list is shown without that step, it does not wait.
    if (withHints && (board.sets.isPending && !board.attachments.isError || staff.isPending)) return null;
    const challenges = withHints && board.sets.data ? board.sets.data.flatMap(set => set.challenges) : undefined;
    const steps = buildSetupSteps({config: config.data, lifecycle: lifecycle.data, attachments: attachments.data, content: content.data, pages: pages.data, mail: mail.data, resources: resources.data, challenges, staff: staff.data?.Items, logo});
    return {steps, summary: summarizeSetup(steps)};
}
