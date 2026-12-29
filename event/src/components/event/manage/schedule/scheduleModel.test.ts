import {describe, expect, it} from "vitest";
import type {ManageStage} from "@/api/manageStages";
import {draftSignature, newPart, partLocks, partOfStage, partsInput, refusedField, scheduleBounds, scheduleErrors, type ScheduleDraft} from "./scheduleModel";

const stage = (extra: Partial<ManageStage> = {}): ManageStage => ({
    ID: "11111111-1111-4111-8111-111111111111", Name: "Частина", RatingWeight: 1, KeepReadable: true, StartMode: 0, StartedAt: null, CountdownSeconds: 10, OpensAt: "2026-10-01T10:00:37Z", ClosesAt: "2026-10-01T12:00:00Z",
    LabRetentionMinutes: null, State: "upcoming", First: false, Last: false, DeployLeadMinutes: 0, ...extra,
});
const draft = (...parts: ScheduleDraft["Parts"]): ScheduleDraft => ({PublishAt: "2026-09-01T10:00", Closes: false, WithdrawAt: "", Parts: parts});
const part = (key: string, OpensAt: string, ClosesAt: string) => ({...newPart(key), OpensAt, ClosesAt});

describe("parts of the schedule", () => {
    it("locks the start of a part that runs and the whole time of a closed one", () => {
        expect(partLocks(stage())).toEqual({opens: false, start: false, closes: false});
        expect(partLocks(stage({State: "open"}))).toEqual({opens: true, start: true, closes: false});
        expect(partLocks(stage({State: "closed"}))).toEqual({opens: true, start: true, closes: true});
        expect(partLocks(undefined)).toEqual({opens: false, start: false, closes: false});
    });

    it("keeps the saved seconds of an untouched date and sends the countdown only by the button", () => {
        const saved = stage();
        const [sent] = partsInput(draft(partOfStage(saved)), [saved]);
        expect(sent.OpensAt).toBe(saved.OpensAt);
        expect(sent).not.toHaveProperty("CountdownSeconds");
        expect(partsInput(draft({...partOfStage(saved), StartMode: 1, Countdown: 30}), [saved])[0].CountdownSeconds).toBe(30);
    });

    it("asks an end of every part but the last, and no overlap", () => {
        const errors = scheduleErrors(draft(part("a", "2026-10-01T10:00", ""), part("b", "2026-10-02T10:00", "")), []);
        expect(Object.keys(errors)).toEqual(["a.ClosesAt"]);
        expect(Object.keys(scheduleErrors(draft(part("a", "2026-10-01T10:00", "2026-10-03T10:00"), part("b", "2026-10-02T10:00", "")), []))).toEqual(["b.OpensAt"]);
    });

    it("asks the closing time only when the event closes, never before the end", () => {
        const one = draft(part("a", "2026-10-01T10:00", "2026-10-01T12:00"));
        expect(scheduleErrors(one, [])).toEqual({});
        expect(scheduleErrors({...one, Closes: true}, [])).toHaveProperty("WithdrawAt");
        expect(scheduleErrors({...one, Closes: true, WithdrawAt: "2026-10-01T11:00"}, [])).toHaveProperty("WithdrawAt");
        expect(draftSignature({...one, WithdrawAt: "2026-10-05T10:00"})).toBe(draftSignature(one));
    });

    it("lets parts meet, and no minute earlier", () => {
        const first = part("a", "2026-10-01T10:00", "2026-10-01T12:00");
        expect(scheduleErrors(draft(first, part("b", "2026-10-01T12:00", "2026-10-01T13:00")), [])).toEqual({});
        expect(Object.keys(scheduleErrors(draft(first, part("b", "2026-10-01T11:59", "2026-10-01T13:00")), []))).toEqual(["b.OpensAt"]);
    });

    it("tells an end moved into the next part at the next part, not moving it", () => {
        const value = draft(part("a", "2026-10-01T10:00", "2026-10-01T14:00"), part("b", "2026-10-01T12:00", "2026-10-01T15:00"));
        expect(Object.keys(scheduleErrors(value, []))).toEqual(["b.OpensAt"]);
        expect(value.Parts[1].OpensAt).toBe("2026-10-01T12:00");
    });

    it("gives every date the window the server allows", () => {
        const value = {...draft(part("a", "2026-10-01T10:00", "2026-10-01T12:00"), part("b", "2026-10-01T13:00", "2026-10-01T15:00")), Closes: true, WithdrawAt: "2026-10-02T00:00"};
        const bounds = scheduleBounds(value, [], {until: "2026-10-03T00:00:00Z"});
        const at = (text: string) => new Date(text).getTime();
        expect(bounds["a.OpensAt"]).toEqual({min: at(value.PublishAt), max: at("2026-10-01T11:59")});
        expect(bounds["a.ClosesAt"]).toEqual({min: at("2026-10-01T10:01"), max: at("2026-10-01T13:00")});
        expect(bounds["b.OpensAt"].min).toBe(at("2026-10-01T12:00"));
        expect(bounds.WithdrawAt.min).toBe(at("2026-10-01T15:00"));
        expect(scheduleErrors({...value, WithdrawAt: "2026-10-01T15:00"}, [])).toEqual({});
        expect(scheduleErrors({...value, WithdrawAt: "2026-10-01T14:59"}, [])).toHaveProperty("WithdrawAt");
    });

    it("refuses a moved start of a saved part in the past, and sends a part that meets at the very instant", () => {
        const saved = stage({OpensAt: "2026-10-01T10:00:00Z", ClosesAt: "2026-10-01T12:00:37Z"});
        const first = partOfStage(saved);
        const moved = {...first, OpensAt: "2026-10-01T09:00"};
        expect(scheduleErrors(draft(moved), [saved], {now: new Date("2026-12-01T00:00:00Z").getTime()})).toHaveProperty(`${moved.key}.OpensAt`);
        expect(scheduleErrors(draft(first), [saved], {now: new Date("2026-12-01T00:00:00Z").getTime()})).toEqual({});
        expect(partsInput(draft(first, part("b", first.ClosesAt, "")), [saved])[1].OpensAt).toBe(saved.ClosesAt);
    });

    it("puts a refusal of the server beside the field it names", () => {
        const value = draft(part("a", "", ""), {...part("b", "", ""), ID: "id-b"});
        expect(refusedField(value, {part: 1, field: "ClosesAt"})).toBe("b.ClosesAt");
        expect(refusedField(value, {partId: "id-b", field: "CountdownSeconds"})).toBe("b.Countdown");
        expect(refusedField(value, {field: "PublishAt"})).toBe("PublishAt");
        expect(refusedField(value, undefined)).toBeNull();
    });
});
