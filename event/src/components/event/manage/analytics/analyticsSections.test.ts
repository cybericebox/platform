// @vitest-environment jsdom
import {describe, expect, it} from "vitest";
import {integrityKinds, integrityPageHref} from "@/api/manageAnalyticsIntegrity";
import {journalFiltersFromParams} from "../journalViews";
import {formatBytes, formatCpu, formatDuration, noValue} from "./analyticsFormat";
import {emptyFlagIndex, attemptMarker, flagOf, indexFlags, kindReason, markerTooltip} from "./integrityModel";

const challenge = "01a0d498-32b3-7a38-8355-30cc209f56ab";
const team = "0190c6a4-0000-7000-8000-000000000001";

describe("value formatting", () => {
    it("writes durations in the two most useful units", () => {
        expect(formatDuration(null)).toBe(noValue);
        expect(formatDuration(45)).toBe("45 с");
        expect(formatDuration(120)).toBe("2 хв");
        expect(formatDuration(95)).toBe("1 хв 35 с");
        expect(formatDuration(3700)).toBe("1 год 1 хв");
        expect(formatDuration(7200)).toBe("2 год");
    });

    it("picks a byte unit and shows CPU as cores", () => {
        expect(formatBytes(512)).toBe("512 Б");
        expect(formatBytes(2048)).toContain("КіБ");
        expect(formatBytes(3 * 1024 ** 3)).toBe("3 ГіБ");
        expect(formatCpu(1500)).toBe("1,5 vCPU");
    });
});

describe("the links from a flagged solve", () => {
    it("opens the integrity page on the team and task", () => {
        const href = integrityPageHref({TeamID: team, ChallengeID: challenge});
        const params = new URL(href, "https://event.test").searchParams;
        expect(href.startsWith("/manage/fairplay?")).toBe(true);
        expect(params.get("teamId")).toBe(team);
        expect(params.get("challengeId")).toBe(challenge);
    });

    it("turns the link's parameters into the journal's filters and ignores junk", () => {
        const filters = journalFiltersFromParams({challengeId: challenge, teamId: "not-an-id", from: "2026-09-29T09:59:00.000Z", to: "garbage"});
        expect(filters.challengeID).toBe(challenge);
        expect(filters.teamID).toBeUndefined();
        expect(filters.from).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
        expect(filters.to).toBeUndefined();
        expect(journalFiltersFromParams({})).toEqual({});
    });
});

describe("journal flags", () => {
    const flag = {TeamChallengeID: "tc1", TeamID: team, ChallengeID: challenge, Count: 1, Signals: ["other"], CrossFlagTimes: ["2026-09-29T10:00:00.500Z"]};
    const ids = {EventTeamID: team, EventChallengeID: challenge, TeamChallengeID: "tc1"};
    const attempt = {...ids, Correct: true, ReceivedAt: "2026-09-29T10:05:00.000Z"};

    it("finds a flag by solve id or by team and task", () => {
        const index = indexFlags([flag]);
        expect(flagOf(index, attempt)).toBe(flag);
        expect(flagOf(index, {...attempt, TeamChallengeID: "other"})).toBe(flag);
        expect(flagOf(index, {...attempt, EventChallengeID: "0190c6a4-0000-7000-8000-0000000000bb", TeamChallengeID: "other"})).toBeNull();
        expect(flagOf(emptyFlagIndex(), attempt)).toBeNull();
    });

    it("marks the correct attempt for the two causes of a violation only", () => {
        expect(attemptMarker(indexFlags([flag]), attempt)).toBeNull();
        expect(attemptMarker(indexFlags([{...flag, Signals: ["other", "no_work"]}]), attempt)?.kinds).toEqual(["no_work"]);
    });

    it("marks an incorrect attempt only when it is a submission of another team's flag", () => {
        const index = indexFlags([flag]);
        expect(attemptMarker(index, {...attempt, Correct: false})).toBeNull();
        expect(attemptMarker(index, {...attempt, Correct: false, ReceivedAt: "2026-09-29T10:00:00.500Z"})?.kinds).toEqual(["cross_flag"]);
        expect(attemptMarker(emptyFlagIndex(), {...attempt, Correct: false, ReceivedAt: "2026-09-29T10:00:00.500Z"})).toBeNull();
    });

    it("gives the precise reason per kind in the tooltip", () => {
        expect(markerTooltip(["no_work"])).toBe("Є підозрілі сигнали для цього розвʼязку: Розвʼязано без роботи із завданням");
        expect(markerTooltip(["cross_flag"])).toBe("Є підозрілі сигнали для цього розвʼязку: Надіслано прапор іншої команди");
        for (const kind of integrityKinds) expect(kindReason(kind)).not.toContain("manage.analytics.integrity.reason");
    });
});
