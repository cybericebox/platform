import {describe, expect, it} from "vitest";
import type {ManageConfig, ManageLifecycle} from "@/api/manage";
import {buildSetupSteps, summarizeSetup, type SetupInput} from "./setupModel";

const config = {Participation: 1, Registration: 2, MaxTeamSize: 4, InfrastructureAllowed: false} as ManageConfig;
const lifecycle = {Configured: true, Status: "published", Infrastructure: {HasDynamicLabs: false, LaboratoriesAvailable: false, RequiresVPN: false, CanStart: true}} as ManageLifecycle;
const mail = {PlatformConfigured: true, SMTP: null, Identity: {Sender: {Name: "", Address: "a@b.c"}, ReplyTo: {Name: "", Address: ""}}, Inherited: {Sender: {Name: "", Address: ""}, ReplyTo: {Name: "", Address: ""}}} as SetupInput["mail"];
const set = (extra: Record<string, unknown> = {}) => ({Status: 0, Scope: "catalog", ...extra}) as never;
const base = (extra: Partial<SetupInput> = {}): SetupInput => ({config, lifecycle, attachments: [set()], content: {Landing: {blocks: [{}]}, LandingDraft: null} as never, mail, ...extra});
const status = (input: SetupInput, id: string) => buildSetupSteps(input).find(step => step.id === id)?.status;

describe("event setup steps", () => {
    it("is complete when every required step is done and the event is published", () => {
        const summary = summarizeSetup(buildSetupSteps(base()));
        expect(summary).toMatchObject({blocked: false, complete: true});
        expect(summary.done).toBe(summary.total);
    });

    it("says what a held publication waits for", () => {
        const input = base({lifecycle: {...lifecycle, Status: "not_published", PublishHeld: true, PublishMissing: ["participation", "resources"]}, content: {Landing: {blocks: []}, LandingDraft: null} as never});
        expect(buildSetupSteps(input).find(step => step.id === "publish")).toMatchObject({status: "blocked", detail: "publishHeld", vars: {missing: "не вибрано тип участі, не заброньовано ресурси"}});
        expect(status(input, "pages")).toBe("optional");
    });

    it("names no reason while there is none to name", () => {
        const input = base({lifecycle: {...lifecycle, Status: "not_published", PublishHeld: true, PublishMissing: []}});
        expect(buildSetupSteps(input).find(step => step.id === "publish")).toMatchObject({status: "blocked", detail: "publishChecking"});
    });

    it("asks for the participation format and the schedule first", () => {
        const input = base({config: {...config, Participation: null}, lifecycle: {...lifecycle, Configured: false, Status: "not_published"}});
        expect(status(input, "participation")).toBe("todo");
        expect(status(input, "schedule")).toBe("todo");
        // The publication is no step to take while others are open: blocked, never the next one, no blocker of its own.
        expect(status(input, "publish")).toBe("blocked");
        expect(summarizeSetup(buildSetupSteps(input))).toMatchObject({blocked: false, next: {id: "participation"}});
        expect(summarizeSetup(buildSetupSteps(input)).complete).toBe(false);
    });

    it("asks for a challenge set when none is attached", () => {
        expect(status(base({attachments: []}), "challenges")).toBe("todo");
    });

    it("counts a task as ready only when participants will see it", () => {
        const hidden = base({attachments: [set({ChallengeCount: 3, PublishedCount: 1}), set({ChallengeCount: 2, PublishedCount: 0})]});
        expect(buildSetupSteps(hidden).find(step => step.id === "challenges")).toMatchObject({status: "todo", detail: "challengesHidden", vars: {count: 4}});
        expect(summarizeSetup(buildSetupSteps(hidden)).complete).toBe(false);
        expect(status(base({attachments: [set({ChallengeCount: 3, PublishedCount: 3})]}), "challenges")).toBe("done");
        expect(status(base({attachments: [set({ChallengeCount: 3, PublishedCount: 3}), set({Status: 2, ChallengeCount: 2, PublishedCount: 0})]}), "challenges")).toBe("done");
    });

    it("does not count modules that will never show", () => {
        const step = (attachments: SetupInput["attachments"]) => buildSetupSteps(base({attachments})).find(item => item.id === "challenges");
        expect(step([set({ID: "a", OpenMode: 4}), set({ID: "b", OpenMode: 0, After: ["a"]}), set({ID: "c", OpenMode: 0})]))
            .toMatchObject({status: "todo", detail: "challengesNotShown", vars: {count: 2}});
        expect(step([set({ID: "a", OpenMode: 0}), set({ID: "b", OpenMode: 2, After: ["a"]})])?.status).toBe("done");
    });

    it("leaves out the steps whose data has not loaded", () => {
        const ids = buildSetupSteps({config, lifecycle}).map(step => step.id);
        expect(ids).not.toContain("challenges");
        expect(ids).not.toContain("pages");
        expect(ids).not.toContain("mail");
    });

    it("keeps advised and optional steps out of the progress count", () => {
        const steps = buildSetupSteps(base({config: {...config, Registration: 0}}));
        expect(steps.find(step => step.id === "registration")?.status).toBe("advised");
        // Only what can hold the event back is counted: a filled description is not an obligatory step.
        const counted = steps.filter(step => ["participation", "schedule", "challenges", "resources", "stands", "publish"].includes(step.id) && step.status !== "optional" && step.status !== "advised");
        expect(summarizeSetup(steps).total).toBe(counted.length);
        expect(summarizeSetup(steps).complete).toBe(true);
    });

    it("advises a description with a picture, a second organizer and a logo, from what the server holds", () => {
        const full = {...config, PreviewDescription: "About", PreviewPicture: "https://x/p.png"};
        expect(status(base(), "description")).toBe("advised");
        expect(status(base({config: {...full, PreviewPicture: ""}}), "description")).toBe("advised");
        expect(status(base({config: full}), "description")).toBe("done");

        const person = (extra: Record<string, unknown> = {}) => ({Expired: false, Pending: false, Role: "event_moderator", ...extra}) as never;
        expect(status(base(), "staff")).toBeUndefined();
        expect(status(base({staff: [person({Role: "event_owner"})]}), "staff")).toBe("advised");
        expect(status(base({staff: [person(), person({Expired: true}), person({Pending: true})]}), "staff")).toBe("advised");
        expect(status(base({staff: [person(), person()]}), "staff")).toBe("done");

        expect(status(base(), "appearance")).toBeUndefined();
        expect(status(base({logo: false}), "appearance")).toBe("advised");
        expect(status(base({logo: true}), "appearance")).toBe("done");
    });

    it("goes stage by stage and names the first required step still open", () => {
        const input = base({config: {...config, Participation: null}, attachments: [], logo: false, lifecycle: {...lifecycle, Status: "not_published"}});
        const stages = buildSetupSteps(input).map(step => step.stage);
        const order = ["basics", "participation", "tasks", "site", "publish"];
        expect(stages).toEqual([...stages].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
        expect(summarizeSetup(buildSetupSteps(input)).next?.id).toBe("participation");
        expect(summarizeSetup(buildSetupSteps(base())).next).toBeUndefined();
    });

    it("shows the stands step only on an event with infrastructure and blocks it when labs cannot start", () => {
        expect(status(base(), "stands")).toBeUndefined();
        const infra = base({config: {...config, InfrastructureAllowed: true}, lifecycle: {...lifecycle, Infrastructure: {...lifecycle.Infrastructure, HasDynamicLabs: true, CanStart: false}}});
        expect(status(infra, "stands")).toBe("blocked");
        expect(summarizeSetup(buildSetupSteps(infra)).blocked).toBe(true);
    });

    it("marks the publication blocked while a blocker stands", () => {
        const infra = base({config: {...config, InfrastructureAllowed: true}, lifecycle: {...lifecycle, Status: "not_published", Infrastructure: {...lifecycle.Infrastructure, HasDynamicLabs: true, CanStart: false}}});
        expect(status(infra, "publish")).toBe("blocked");
    });

    it("takes the sender from the platform when the event has none of its own", () => {
        const inherited = {PlatformConfigured: true, SMTP: null, Identity: {Sender: {Name: "", Address: ""}}, Inherited: {Sender: {Name: "", Address: "x@y.z"}}} as never;
        expect(status(base({mail: inherited}), "mail")).toBe("done");
        expect(status(base({mail: {PlatformConfigured: true, SMTP: null, Identity: {Sender: {Name: "", Address: ""}}, Inherited: {Sender: {Name: "", Address: ""}}} as never}), "mail")).toBe("advised");
    });

    it("does not ask for a main page: without one a guest signs in at once", () => {
        for (const LandingDraft of [null, {}]) {
            const input = base({content: {Landing: {blocks: []}, LandingDraft} as never});
            expect(buildSetupSteps(input).find(item => item.id === "pages")).toMatchObject({status: "optional", detail: "pagesNone"});
        }
        expect(summarizeSetup(buildSetupSteps(base({content: {Landing: {blocks: []}, LandingDraft: null} as never}))).complete).toBe(summarizeSetup(buildSetupSteps(base())).complete);
    });

    it("keeps a published home page done while a draft waits, with only a hint", () => {
        const clean = summarizeSetup(buildSetupSteps(base()));
        const input = base({content: {Landing: {blocks: [{}]}, LandingDraft: {}} as never});
        const step = buildSetupSteps(input).find(item => item.id === "pages")!;
        expect(step.status).toBe("done");
        expect(step.detail).toBe("pagesPublished");
        expect(step.warning?.detail).toBe("pagesDraft");
        expect(summarizeSetup(buildSetupSteps(input)).done).toBe(clean.done);
    });

    it("hints that a programme standing only on the main page is read by guests alone", () => {
        const landing = {content: {Landing: {blocks: [{type: "timeline"}]}, LandingDraft: null} as never};
        const inside = (extra: Record<string, unknown> = {}) => ({PublishedAt: "2026-10-01T10:00:00Z", Visibility: 1, Navigation: 1, Document: {blocks: [{type: "timeline"}]}, ...extra}) as never;
        const warning = (pages: SetupInput["pages"]) => buildSetupSteps(base({...landing, pages})).find(item => item.id === "pages")!.warning;
        expect(warning([])).toMatchObject({detail: "pagesProgrammeOutside", href: "/manage/content/pages/new"});
        expect(warning([inside({Visibility: 2}), inside({PublishedAt: null}), inside({Navigation: 0})])?.detail).toBe("pagesProgrammeOutside");
        expect(warning([inside()])).toBeUndefined();
        expect(warning(undefined)).toBeUndefined();
    });

    it("asks for a resource reservation while lab sets are attached and the platform has not reserved", () => {
        const lab = base({config: {...config, InfrastructureAllowed: true}, attachments: [set({Infrastructure: true})]});
        expect(status({...lab, resources: {Reserved: false} as never}, "resources")).toBe("todo");
        expect(status({...lab, resources: {Reserved: true} as never}, "resources")).toBe("done");
        expect(status(lab, "resources")).toBeUndefined();
        expect(status({...base({config: {...config, InfrastructureAllowed: true}}), resources: {Reserved: false} as never}, "resources")).toBeUndefined();
        expect(summarizeSetup(buildSetupSteps({...lab, resources: {Reserved: false} as never})).complete).toBe(false);
    });

    it("warns, without blocking, about hints participants will not see or that cost nothing", () => {
        const warning = (input: SetupInput) => buildSetupSteps(input).find(step => step.id === "challenges");
        const hint = (Cost: number) => ({Cost});
        expect(warning(base({challenges: [{HintsEnabled: true, Hints: [hint(5)]}]}))?.warning).toBeUndefined();
        expect(warning(base({challenges: [{HintsEnabled: false, Hints: [hint(5)], Snapshot: {name: "Caesar"}}, {HintsEnabled: true, Hints: [hint(0), hint(0)], Snapshot: {name: "Base64"}}, {HintsEnabled: false, Hints: []}]}))?.warning).toEqual({detail: "challengesHintsBoth", vars: {hidden: "Caesar", free: "Base64", off: 1, costless: 1}});
        expect(warning(base({challenges: [{HintsEnabled: false, Hints: [hint(5)]}]}))?.status).toBe("done");
    });

    it("says whether letters go, not only whether an address is typed", () => {
        const step = (value: Record<string, unknown>) => buildSetupSteps(base({mail: {Identity: {Sender: {Name: "", Address: "a@b.c"}}, Inherited: {Sender: {Name: "", Address: ""}}, ...value} as never})).find(item => item.id === "mail");
        expect(step({PlatformConfigured: false, SMTP: null})).toMatchObject({status: "advised", detail: "mailNotConfigured"});
        expect(step({PlatformConfigured: false, SMTP: {}})).toMatchObject({status: "done", detail: "mailReady", vars: {address: "a@b.c"}});
    });

    it("says who sees the results", () => {
        const detail = (ScoreboardVisibility: number) => buildSetupSteps(base({config: {...config, ScoreboardVisibility} as ManageConfig})).find(item => item.id === "results")?.detail;
        expect([detail(0), detail(1), detail(2)]).toEqual(["resultsStaff", "resultsParticipants", "resultsPublic"]);
    });
});
