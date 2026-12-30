import {describe, expect, it} from "vitest";
import {demoParticipant} from "./demoParticipant";
import {ParticipantEventInfoSchema} from "@/types/participantEventInfo";

const event = {EventID: "01900000-0000-7000-8000-000000000001", Participation: 1} as never;
const state = {status: 2, team: null} as never;

describe("who the demonstration's pages are drawn for", () => {
    it("is a participant, with the frame and the pages of one, once registered", () => {
        const value = demoParticipant(event, state, {BoardView: "columns", ShowDifficulty: false, HintChargeMode: "balance"} as never)!;
        expect(ParticipantEventInfoSchema.parse(value.participantInfo)).toMatchObject({BoardView: "columns", ShowDifficulty: false, HintChargeMode: "balance", Participation: 1});
    });
    it("is nobody before the registration", () => {
        expect(demoParticipant(event, {status: 0, team: null} as never, null)).toBeNull();
    });
});
