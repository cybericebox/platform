import type {ManageConfig, ManageContent, ManageLifecycle, ManagePage} from "@/api/manage";
import type {EventExerciseAttachment} from "@/api/manageChallenges";
import type {EventMailSettings} from "@/api/manageMail";
import type {StaffItem} from "@/api/manageStaff";
import type {ManageResources} from "@/api/manageResources";
import {infrastructureMismatch} from "../exercises/attachmentModel";
import {blockerOf, SHOWING} from "../exercises/showingModel";
import {landingPublished, missingNames} from "../publication";

// done: nothing left to do. todo: a required step that is still open.
// review: nothing is wrong, but the organizer has not looked at it yet (still open).
// blocked: a required step that cannot finish until something is fixed.
// advised: the server shows it is missing; worth doing, never required.
// optional: nothing is required and the server has nothing to say; the default is fine, the page is there to tune it.
export type SetupStatus = "done" | "todo" | "review" | "blocked" | "advised" | "optional";
export type SetupStepID = "description" | "participation" | "schedule" | "registration" | "staff" | "challenges" | "resources" | "stands" | "scoring" | "pages" | "appearance" | "mail" | "results" | "publish";
export type SetupStage = "basics" | "participation" | "tasks" | "site" | "publish";
type SetupVars = Record<string, string | number>;
// warning: an informational note under the step; it never changes the status.
export type SetupStep = {id: SetupStepID; stage: SetupStage; status: SetupStatus; href: string; detail: string; vars?: SetupVars; warning?: {detail: string; vars?: SetupVars; href?: string; link?: string}};

// The part of a board task the hint warning reads.
export type SetupBoardChallenge = {HintsEnabled: boolean; Hints: {Cost: number}[]; Snapshot?: {name: string}};

// The first few names, so a warning says which tasks it means and stays one line.
const namesOf = (challenges: SetupBoardChallenge[]) => challenges.slice(0, 3).map(item => item.Snapshot?.name ?? "").join(", ") + (challenges.length > 3 ? "…" : "");

// Whatever has loaded so far; a missing part leaves its step out rather than guessing.
export type SetupInput = {
    config: ManageConfig;
    lifecycle: ManageLifecycle;
    attachments?: EventExerciseAttachment[];
    content?: ManageContent;
    // The pages of the site: what participants find inside.
    pages?: ManagePage[];
    mail?: EventMailSettings;
    resources?: ManageResources;
    // The tasks of every active set; without them the hint warning is left out.
    challenges?: SetupBoardChallenge[];
    staff?: StaffItem[];
    // Whether the event has its own logo.
    logo?: boolean;
};

const stageOf: Record<SetupStepID, SetupStage> = {
    description: "basics", participation: "basics", schedule: "basics", registration: "participation", staff: "participation",
    challenges: "tasks", resources: "tasks", stands: "tasks", scoring: "tasks",
    pages: "site", appearance: "site", mail: "site", results: "site", publish: "publish",
};
// The order of the steps, stage by stage.
const order = Object.keys(stageOf) as SetupStepID[];
// The obligatory steps: only these can hold the event back. The rest are worth doing and never counted.
const OBLIGATORY = new Set<SetupStepID>(["participation", "schedule", "challenges", "resources", "stands", "publish"]);
export const obligatory = (step: {id: SetupStepID; status: SetupStatus}) => OBLIGATORY.has(step.id) && step.status !== "optional" && step.status !== "advised";

// detail is a message key suffix under manage.setup.detail.
// Participants live inside and never see the main page: a programme that stands only there is read by guests alone.
const hasProgramme = (document: {blocks: {type: string}[]}) => document.blocks.some(block => block.type === "timeline");
const programmeOutsideOnly = (content: ManageContent, pages: ManagePage[]) => hasProgramme(content.Landing)
    && !pages.some(page => !!page.PublishedAt && page.Visibility !== 2 && page.Navigation !== 0 && hasProgramme(page.Document));

export function buildSetupSteps({config, lifecycle, attachments, content, pages, mail, resources, challenges, staff, logo}: SetupInput): SetupStep[] {
    const steps: Omit<SetupStep, "stage">[] = [];
    const published = lifecycle.Status !== "not_published";

    steps.push(config.PreviewDescription && config.PreviewPicture
        ? {id: "description", status: "done", href: "/manage/settings", detail: "descriptionReady"}
        : {id: "description", status: "advised", href: "/manage/settings", detail: "descriptionMissing"});

    steps.push(config.Participation === null
        ? {id: "participation", status: "todo", href: "/manage/participation", detail: "participationPending"}
        : {id: "participation", status: "done", href: "/manage/participation", detail: config.Participation === 1 ? "participationTeams" : "participationSolo", vars: {size: config.MaxTeamSize}});

    steps.push(config.Registration === 0
        ? {id: "registration", status: "advised", href: "/manage/registration", detail: "registrationClosed"}
        : {id: "registration", status: "done", href: "/manage/registration", detail: config.Registration === 1 ? "registrationApproval" : "registrationOpen"});

    // The saved times themselves: the page formats them.
    const times = lifecycle.StartAt ? {start: lifecycle.StartAt, ...(lifecycle.FinishAt ? {finish: lifecycle.FinishAt} : {})} : undefined;
    steps.push(lifecycle.Configured
        ? {id: "schedule", status: "done", href: "/manage/schedule", ...(times ? {detail: lifecycle.FinishAt ? "scheduleRange" : "scheduleStart", vars: times} : {detail: "scheduleSaved"})}
        : {id: "schedule", status: "todo", href: "/manage/schedule", detail: "schedulePending"});

    if (attachments) {
        const active = attachments.filter(item => item.Status === 0);
        const blocked = active.filter(item => infrastructureMismatch(item, config.InfrastructureAllowed));
        // Participants never see a module whose showing is not chosen, or one that comes after such a module.
        const unshown = active.filter(item => item.OpenMode === SHOWING.notChosen || blockerOf(item, active) !== "");
        // The same count as «Зараз»: a task participants will not see is not ready.
        const hidden = active.reduce((sum, item) => sum + Math.max(0, (item.ChallengeCount ?? 0) - (item.PublishedCount ?? 0)), 0);
        steps.push(blocked.length > 0
            ? {id: "challenges", status: "blocked", href: "/manage/modules", detail: "challengesBlocked", vars: {names: blocked.map(item => item.ExerciseName).join(", ")},
                // What to do about it, in the row itself: stands can be switched on only before publication.
                warning: {detail: lifecycle.Status === "not_published" ? "challengesFixBefore" : "challengesFixAfter"}}
            : active.length === 0
                ? {id: "challenges", status: "todo", href: "/manage/modules", detail: "challengesNone"}
                : hidden > 0
                    ? {id: "challenges", status: "todo", href: "/manage/modules", detail: "challengesHidden", vars: {count: hidden}}
                    : unshown.length > 0
                        ? {id: "challenges", status: "todo", href: "/manage/modules", detail: "challengesNotShown", vars: {count: unshown.length}}
                        : {id: "challenges", status: "done", href: "/manage/modules", detail: "challengesReady", vars: {count: active.length}});
        const hinted = (challenges ?? []).filter(challenge => challenge.Hints.length > 0);
        const off = hinted.filter(challenge => !challenge.HintsEnabled);
        const free = hinted.filter(challenge => challenge.HintsEnabled && challenge.Hints.every(hint => hint.Cost === 0));
        if (off.length + free.length > 0 && blocked.length === 0) steps[steps.length - 1].warning = off.length && free.length
            ? {detail: "challengesHintsBoth", vars: {hidden: namesOf(off), free: namesOf(free), off: off.length, costless: free.length}}
            : off.length ? {detail: "challengesHintsHidden", vars: {hidden: namesOf(off), off: off.length}} : {detail: "challengesHintsFree", vars: {free: namesOf(free), costless: free.length}};

        // Lab tasks need a reservation the platform administrator makes.
        if (config.InfrastructureAllowed && resources && active.some(item => item.Infrastructure)) {
            steps.push(resources.Reserved
                ? {id: "resources", status: "done", href: "/manage/resources", detail: "resourcesReserved"}
                : {id: "resources", status: "todo", href: "/manage/resources", detail: "resourcesNone"});
        }
    }

    if (staff) {
        // Those who act now: an expired grant or an invitation nobody took up does not help on the day.
        const acting = staff.filter(item => !item.Expired && !item.Pending).length;
        steps.push(acting > 1
            ? {id: "staff", status: "done", href: "/manage/staff", detail: "staffMany", vars: {count: acting}}
            : {id: "staff", status: "advised", href: "/manage/staff", detail: "staffAlone"});
    }

    steps.push({id: "scoring", status: "optional", href: "/manage/modules/scoring", detail: "scoringDefault"});
    if (content) {
        // The main page is optional: without one a guest signs in at once. A saved draft never changes the step, it
        // only adds a hint.
        const warning = pages && programmeOutsideOnly(content, pages) ? {detail: "pagesProgrammeOutside", href: "/manage/content/pages/new", link: "pagesAdd"}
            : content.LandingDraft ? {detail: "pagesDraft"} : undefined;
        steps.push(landingPublished(content)
            ? {id: "pages", status: "done", href: "/manage/content/landing", detail: "pagesPublished", ...(warning ? {warning} : {})}
            : {id: "pages", status: "optional", href: "/manage/content/landing", detail: "pagesNone"});
    }

    if (logo !== undefined) {
        steps.push(logo
            ? {id: "appearance", status: "done", href: "/manage/settings", detail: "appearanceLogo"}
            : {id: "appearance", status: "advised", href: "/manage/settings", detail: "appearanceNoLogo"});
    }

    if (mail) {
        const sender = mail.Identity.Sender.Address || mail.Inherited.Sender.Address;
        // An address alone sends nothing: there must be the platform's mail or the event's own server.
        steps.push(!mail.PlatformConfigured && !mail.SMTP
            ? {id: "mail", status: "advised", href: "/manage/notifications/settings", detail: "mailNotConfigured"}
            : sender
                ? {id: "mail", status: "done", href: "/manage/notifications/settings", detail: "mailReady", vars: {address: sender}}
                : {id: "mail", status: "advised", href: "/manage/notifications/settings", detail: "mailNoSender"});
    }

    steps.push({id: "results", status: "optional", href: "/manage/results/visibility", detail: (["resultsStaff", "resultsParticipants", "resultsPublic"] as const)[config.ScoreboardVisibility] ?? "resultsStaff"});

    // Only an event whose tasks start stands has anything to say about them.
    if (config.InfrastructureAllowed && lifecycle.Infrastructure.HasDynamicLabs) {
        steps.push(!lifecycle.Infrastructure.CanStart
            ? {id: "stands", status: "blocked", href: "/manage/stands", detail: "standsBlocked"}
            : {id: "stands", status: "done", href: "/manage/stands", detail: "standsReady"});
    }

    // Publishing waits for every required step before it.
    const open = steps.filter(step => step.status === "todo" || step.status === "review" || step.status === "blocked");
    steps.push(published
        ? {id: "publish", status: "done", href: "/manage/schedule", detail: "publishDone"}
        // The moment has come and the server holds the publication: it says what for.
        // Held with nothing to name: what was missing is done, the server releases the hold with its next pass.
        : lifecycle.PublishHeld && lifecycle.PublishMissing.length === 0
            ? {id: "publish", status: "blocked", href: "/manage/schedule", detail: "publishChecking"}
        : lifecycle.PublishHeld
            ? {id: "publish", status: "blocked", href: "/manage/schedule", detail: "publishHeld", vars: {missing: missingNames(lifecycle.PublishMissing)}}
        : open.length > 0
            // Not a step one can take now: blocked until the others are done.
            ? {id: "publish", status: "blocked", href: "/manage/schedule", detail: "publishWaiting", vars: {count: open.length}}
            : {id: "publish", status: "todo", href: "/manage/schedule", detail: "publishReady"});
    return steps.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map(step => ({...step, stage: stageOf[step.id]}));
}

// next: the first required step still open, what the organizer does now.
export type SetupSummary = {done: number; total: number; blocked: boolean; complete: boolean; next?: SetupStep};

// Only the obligatory steps are counted.
export function summarizeSetup(steps: SetupStep[]): SetupSummary {
    const counted = steps.filter(obligatory);
    const done = counted.filter(step => step.status === "done").length;
    // A publication that waits for other steps is no blocker of its own and no next step.
    const waits = (step: SetupStep) => step.id === "publish" && step.status === "blocked";
    const blocked = counted.some(step => step.status === "blocked" && !waits(step));
    return {done, total: counted.length, blocked, complete: !blocked && done === counted.length, next: counted.find(step => step.status !== "done" && !waits(step))};
}
