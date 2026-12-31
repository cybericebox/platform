// Every action answers (root AGENTS.md, «Feedback»). Each write of the site says here how it answers: a new one
// fails this test until it is listed, and a listed «answered» one fails when a place that calls it says nothing.
import {readFileSync, readdirSync} from "node:fs";
import {join, relative} from "node:path";
import {describe, expect, it} from "vitest";

const words = (text: string) => text.trim().split(/\s+/);

// Answered by a toast: what was saved, sent, deleted or made.
const ANSWERED = words(`
    leaveEventTeam formEventTeam regenerateEventTeamCode transferEventTeamCaptain putPageGate savePreviewSettings
    putManageSignInCode renameEventTeam disbandEventTeam updateOwnTeamFields putManageName putManageConfig
    putManageTheme putManageGeneral putManageAppearance removeManageLogo uploadManagePreviewPicture
    removeManagePreviewPicture putManageLifecycle putManageScoring createManagePage 
    publishManagePage discardManagePageDraft deleteManagePage publishManageLanding unpublishManageLanding
    discardManageLandingDraft putManageLanding downloadReportFile annulManageSolve decideManageAttempt
    createManageBanner updateManageBanner deleteManageBanner createBroadcastTemplate updateBroadcastTemplate
    deleteBroadcastTemplate cancelEventBroadcast sendEventBroadcast putEventExerciseOrder openEventExercise
    attachEventExercise updateEventExercise forkEventExercise revertEventExercise setModulesShowing
    detachEventExercise updateEventBoardChallenge updateEventChallengeScoring markTaskWrong unmarkTaskWrong
    updateEventChallengeHintCosts setEventHints applyCorrection customizeManageEmailTemplate
    rollbackManageEmailTemplate createManageEmailTemplate publishManageEmailTemplate
    resetManageEmailTemplate deleteManageEmailTemplate sendManageEmailTemplateTest decideCase reviseCase
    answerReport createManageGenericForm updateManageGenericForm deleteManageGenericForm putManageLabsSettings
    resetStandDevice setStandDeviceRescue recreateStand saveManageLiveDraft publishManageLive
    setLiveParticipantScreen deleteLiveScreen publishLiveScreen issueLiveScreenLink regenerateLiveScreenLink
    revokeLiveScreenLink putEventMailIdentity putEventMailSMTP deleteEventMailSMTP resendEventMail
    putManageNotificationSubscription resetManageNotificationSubscription createManageInAppTemplate
    customizeManageInAppTemplate rollbackManageInAppTemplate publishManageInAppTemplate
    sendManageInAppTemplateTest deleteManageInAppTemplate resetManageInAppTemplate putManageParticipantForm
    decideManageParticipant resendManageInvitation revokeManageInvitation putManageParticipantAnswers
    changeInvitationEmail moveParticipantToTeam replaceTeamMember createFormRule setAssignmentBlocks
    acceptDelivery returnDelivery waiveDelivery setAssignmentRemind remindAssignment deleteAssignment
    requestResourceChange putResultsSettings setResultsOpened sendResultsNotice extendRun passHead addStaff
    changeStaffUntil removeStaff putManageStaffFields createManageStage updateManageStage deleteManageStage
    setExerciseStage putManageSchedule setStageTeams copyStageTeams extendStage putManageTeamFields
    updateManageTeam setManageTeamAdmission setManageTeamHidden formManageTeams deleteManageTeam
    changeManageTeamMember transferManageTeamCaptain submitEventForm sendReport putSelfPseudonym
    putOwnParticipantAnswers resetPreviewRuns
`);

// The result is on the screen at once: the thing opens, appears or the page changes.
const SEEN = words(`
    uploadSelfAnswerFile uploadSelfFormAnswerFile uploadManageAnswerFile createEventTeam joinEventTeam sendInvitations
    createManageTeams stopOwnLab restartOwnLab issueVPNConfig
    signInByCode completeProfileStep issueSignInCode resolveInboxRequest uploadManageBrandDraft
    uploadManageBannerImage uploadManageLogo bulkSetEventExerciseScoring bulkDetachEventExercises
    uploadManageEmailImage openCase openCaseFromReport createLiveScreen renameLiveScreen duplicateLiveScreen
    uploadLiveLogo testEventMailSMTP pressRun cancelRun finishRun submitModeratorFlag confirmPage submitChallenge
    openLabLink unlockChallengeHint submitSelfParticipantForm joinSelfEvent acceptSelfInvitation
    declineSelfInvitation submitPreviewFlag unlockPreviewHint startPreviewRun stopPreviewRun stopOwnTestLab
    openPreviewLabLink
`);

// Nothing by the rule: read marks, sign out, column choice, silent beacons.
const SILENT = words(`
    answerBody resetTaskOpenedBeacon resetVersions
    signOut markInboxRead markInboxAllRead putManageListColumns markTheoryRead markPreviewRead
    dismissPersonalBanner reportTaskOpened
`);

// Changes nothing: it only asks, over POST.
const READS = words(`
    countEventBroadcastAudience previewCorrection previewManageEmailTemplate
`);

// A draft that saves itself: the editor's head says «Зберігаємо…» / «Збережено».
const HEADER = words(`
    saveManagePageDraft updateManageEmailTemplate updateManageInAppTemplate
    saveLiveScreenDraft
`);

// A place that hands the write on: the file that answers for it.
const ANSWERED_IN: Record<string, string> = {
    "components/event/manage/broadcasts/BannersAdmin.tsx": "notifications/banners/BannersPage.tsx",
    "components/event/manage/now/AnnounceDialog.tsx": "components/event/manage/now/NowPage.tsx",
    "components/event/manage/MailJournal.tsx": "notifications/journal/DispatchJournal.tsx",
    "components/event/manage/people/PeopleDialogs.tsx": "components/event/manage/people/PeopleManager.tsx",
};

const src = __dirname;
const ui = join(src, "../../ui/src");
const files = (dir: string): string[] => readdirSync(dir, {withFileTypes: true}).flatMap(entry =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) && !/\.test\.|^test/.test(entry.name) ? [join(dir, entry.name)] : []);
const sources = new Map(files(src).map(path => [relative(src, path), readFileSync(path, "utf8")]));
const answers = (path: string) => /\b(savedToast|downloadedToast|toast\.success|toast)\(/.test(sources.get(path) ?? readFileSync(join(ui, path), "utf8"));
const answered = (path: string) => answers(ANSWERED_IN[path] ?? path);


const isApi = (path: string) => path.startsWith("api/");
const VERBS = /^(accept|add|admit|annul|answer|apply|attach|bulk|cancel|change|confirm|copy|create|customize|decide|decline|delete|detach|disband|dismiss|duplicate|extend|finish|fork|form|issue|join|leave|mark|move|open|pass|press|publish|put|recreate|regenerate|remind|remove|rename|replace|request|resend|reset|resolve|restart|return|revert|revise|revoke|rollback|save|send|set|start|stop|submit|transfer|unlock|unmark|unpublish|update|upload|waive)[A-Z]/;

// The exported functions of the data layer that send anything but a read.
const writes = [...sources].filter(([path]) => /^(api|utils|lib)\//.test(path)).flatMap(([path, text]) =>
    text.split(/^(?=(?:export |async function |function |const |let |type |interface |class ))/m).flatMap(chunk => {
        const name = /^export (?:(?:async )?function (\w+)|const (\w+) = (?:async )?\()/.exec(chunk)?.slice(1).find(Boolean);
        // By what it sends, or, where a shared request helper hides that, by what it is called.
        return name && (/["'](POST|PUT|DELETE|PATCH)["']/.test(chunk) || isApi(path) && VERBS.test(name)) ? [name] : [];
    }));

describe("every action answers", () => {
    it("says how each write answers", () => {
        const listed = [...ANSWERED, ...SEEN, ...SILENT, ...READS, ...HEADER];
        expect({extra: writes.filter(n => !listed.includes(n)), gone: listed.filter(n => !writes.includes(n))}).toEqual({extra: [], gone: []});
    });

    it("answers wherever an answered write is called", () => {
        const mute = ANSWERED.flatMap(name => [...sources]
            .filter(([path, text]) => !isApi(path) && new RegExp(`\\b${name}\\b`).test(text) && !answered(path))
            .map(([path]) => `${name} — ${path}`));
        expect(mute).toEqual([]);
    });

    it("answers wherever a file is handed to the browser", () => {
        // A task's attachment is seen in the browser's downloads: only its failure is told.
        const seen = "components/event/challenges/AttachmentDownload.tsx";
        const mute = [...sources].filter(([path, text]) => !isApi(path) && !path.startsWith("host/") && path !== seen && /\bsaveCsv\(|\.download = /.test(text) && !answered(path)).map(([path]) => path);
        expect(mute).toEqual([]);
    });
});
