import {afterEach, describe, expect, it, vi} from "vitest";

// The shapes the server really sends (checked against a running backend): a Go nil list is null, a pointer is null, a state
// the page does not know must not break the whole list.
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
afterEach(() => fetchMock.mockReset());
const reply = (Data: unknown) => ({ok: true, status: 200, headers: new Headers(), json: async () => ({Data})});
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("answers as the server sends them", () => {
    it("reads an answer to an ordinary question: the big task name is null", async () => {
        const {getManageAttempts, emptyAttemptFilters} = await import("./manageAttempts");
        const item = {ID: uid(1), EventTeamID: uid(2), TeamName: "Alpha", TeamChallengeID: uid(3), EventChallengeID: uid(4), ChallengeName: "Q", EventExerciseID: uid(5), UserID: uid(6), ParticipantName: "A", Answer: "x", ExpectedFlag: null,
            AutomaticCorrect: false, Decision: "automatic", DecisionReason: null, DecidedBy: null, DecidedAt: null, DecisionID: null, Correct: false, ReceivedAt: "2026-12-22T10:00:00Z", Points: null, AttemptsAllowed: null, AttemptsUsed: null, Reviewed: false, ReviewPending: false, QuestionText: null, BigTaskName: null};
        fetchMock.mockResolvedValue(reply({Items: [item], Total: 1}));
        const page = await getManageAttempts("e", emptyAttemptFilters, null);
        expect(page.Items[0].BigTaskName).toBe("");
    });

    it("reads a list the server sends as null, and a decision it does not know", async () => {
        const {getManageAttempts, emptyAttemptFilters} = await import("./manageAttempts");
        fetchMock.mockResolvedValue(reply({Items: null, Total: 0}));
        expect((await getManageAttempts("e", emptyAttemptFilters, null)).Items).toEqual([]);
        const item = {ID: uid(1), EventTeamID: uid(2), TeamName: "Alpha", TeamChallengeID: uid(3), EventChallengeID: uid(4), ChallengeName: "Q", EventExerciseID: uid(5), UserID: uid(6), ParticipantName: "A", Answer: "x", ExpectedFlag: null,
            AutomaticCorrect: false, Decision: "annulled", DecisionReason: null, DecidedBy: null, DecidedAt: null, DecisionID: null, Correct: false, ReceivedAt: "2026-12-22T10:00:00Z", Points: null, AttemptsAllowed: null, AttemptsUsed: null, Reviewed: false, ReviewPending: false, QuestionText: null, BigTaskName: null};
        fetchMock.mockResolvedValue(reply({Items: [item], Total: 1}));
        expect((await getManageAttempts("e", emptyAttemptFilters, null)).Items[0].Decision).toBe("automatic");
    });

    it("reads the machines of a report: states in words, ready as a flag, or none", async () => {
        const {reportSchema} = await import("./manageFairplay");
        const base = {ID: uid(1), TeamID: uid(2), TeamName: "A", Kind: "problem", ChallengeID: uid(3), CaseID: null, Body: "b", Status: "open", Answer: "", AnsweredBy: null, AnsweredAt: null, OpenedCaseID: null, CreatedAt: "2026-12-22T10:00:00Z"};
        expect(reportSchema.parse({...base, Context: {machines: {actual: "none"}}}).Context.machines?.actual).toBe("none");
        expect(reportSchema.parse({...base, Context: {machines: {desired: "Running", actual: "Running", ready: true, failure: ""}}}).Context.machines?.ready).toBe(true);
    });

    it("reads a team the jury suspended, and a standing it does not know as none", async () => {
        const {getManageTeams} = await import("./manageTeams");
        const team = (Standing: unknown) => ({ID: uid(1), Name: "T", CaptainID: uid(2), Hidden: false, MemberCount: 1, CreatedAt: "2026-12-22T10:00:00Z", Standing});
        fetchMock.mockResolvedValue(reply({Items: [team("suspended"), team("banished"), team(null)], Total: 3}));
        const page = await getManageTeams("e", null);
        expect(page.Items.map(item => item.Standing)).toEqual(["suspended", "", ""]);
    });
});
