import {describe, it, expect} from "vitest";
import {randomBytes, randomUUID} from "node:crypto";
import {as, raw, data, until, EVENT_ID as E} from "../lib/shim";
import {state} from "../lib/state";
import {refused} from "../lib/expect";
import * as pc from "@/api/participantChallenges";
import * as challenges from "@/api/manageChallenges";
import * as stages from "@/api/manageStages";
import {lastAnswerText} from "@/components/event/challenges/answerChoice";

// A theory task and the answers that are chosen, made by the organizer in the catalog and played on the board. The files
// of a theory task are kept in the object storage the task starts for the run.
const API = "https://api.example.test";
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
// One second of a 64x64 film (H.264 in mp4).
const MP4 = Uint8Array.from(Buffer.from("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN1bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAqB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAQAAABAAAAAAIYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABw21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYNzdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UQmwEQAAAMABAAAAwAoPEiWWAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAYcAAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAACAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAADhjdHRzAAAAAAAAAAUAAAABAAAQAAAAAAEAACgAAAAAAQAAEAAAAAABAAAAAAAAAAEAAAgAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAFAAAAAQAAAChzdHN6AAAAAAAAAAAAAAAFAAAC3AAAAA4AAAAMAAAADAAAAAwAAAAUc3RjbwAAAAAAAAABAAADpQAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAxZtZGF0AAACrQYF//+p3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMiBiMzU2MDVhIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTIgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAnZYiEABL//ujJ/Mstta71FLZZOmvaccwj0dI/65B2ZLyCHBWQeLidAAAACkGaJGxD//6pnTQAAAAIQZ5CeIIfAscAAAAIAZ5hdEP/BMQAAAAIAZ5jakP/BMU=", "base64"));
const doc = {root: {type: "root", version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", text: "Read this first.", version: 1}]}]}};

async function upload(name: string, type: string, bytes: Uint8Array): Promise<string> {
    const boundary = "contract" + randomBytes(8).toString("hex");
    const body = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    const response = await fetch(API + "/api/exercises/files", {method: "POST", headers: {"Content-Type": "multipart/form-data; boundary=" + boundary}, body});
    return data({status: response.status, json: await response.json()}, "upload " + name).FileID;
}

async function publishTask(name: string, tasks: unknown[]): Promise<string> {
    const exercise = data(await raw("POST", "/api/exercises", {Name: name, Description: "", Tags: ["web"], OwnerEventID: null}), "create " + name);
    const draft = await raw("GET", "/api/exercises/" + exercise.ID + "/draft");
    data(await raw("PUT", "/api/exercises/" + exercise.ID + "/draft", {Revision: draft.json?.Data?.Revision ?? "", AdminNote: "", Variants: [{Index: 0, Note: "", Tasks: tasks, Topology: {}}]}), "save " + name);
    const version = data(await raw("POST", "/api/exercises/" + exercise.ID + "/publish"), "publish " + name);
    const attachment = await challenges.attachEventExercise(E, version.ID, 0, null);
    await stages.setExerciseStage(E, attachment.ID, state.partTwo!);
    await challenges.setModulesShowing(E, [attachment.ID], {OpenMode: 0, OpenAt: null, OpenAfterSeconds: null, CloseAt: null, CloseAfterSeconds: null});
    return attachment.ID;
}

export function modules() {
    describe("theory and chosen answers", () => {
        let lesson = "", reading = "", image = "", film = "", file = "";
        const fileText = "one line of the log\n";
        const find = async (name: string) => (await pc.getOwnBoard(E)).Challenges.find(item => item.Snapshot.name === name)!;
        const big = async (id: string) => (await pc.getOwnBoard(E)).BigTasks.find(item => item.ID === id)!;
        const send = (challenge: string, answer: pc.AnswerInput) => pc.submitChallenge(E, challenge, answer, randomUUID());
        const get = async (url: string) => { const response = await fetch(url); return {status: response.status, type: response.headers.get("content-type"), text: await response.text()}; };

        it("the organizer publishes a theory task and the three chosen kinds", async () => {
            as("org");
            image = await upload("scheme.png", "image/png", PNG);
            film = await upload("film.mp4", "video/mp4", MP4);
            file = await upload("access.log", "text/plain", Buffer.from(fileText));
            const theory = {Name: "How to read a log", Difficulty: "", Kind: "theory", Check: {}, Content: [
                {Type: "text", Doc: doc},
                {Type: "image", FileID: image, Name: "scheme.png", Alt: "Scheme"},
                {Type: "video", FileID: film, Name: "film.mp4", Title: "Short film"},
                {Type: "embed", Provider: "youtube", VideoID: "dQw4w9WgXcQ", Title: "One case"},
                {Type: "file", FileID: file, Name: "access.log"},
            ]};
            const practice = (Name: string, Answer: unknown) => ({Name, Description: doc, Difficulty: "easy", Check: {Answer}});
            lesson = await publishTask("Contract lesson", [theory,
                practice("One port", {Type: "one", Options: [{Text: "21"}, {Text: "22", Correct: true}, {Text: "23"}]}),
                practice("Many signs", {Type: "many", Options: [{Text: "401 in a row", Correct: true}, {Text: "a favicon"}, {Text: "new names each second", Correct: true}]}),
                practice("Service and port", {Type: "match", Pairs: [{Left: "SSH", Right: "22"}, {Left: "HTTP", Right: "80"}], Distractors: [{Text: "443"}]}),
            ]);
            reading = await publishTask("Contract reading", [{...theory, Name: "Only to read", Content: [{Type: "text", Doc: doc}]}]);
        });

        it("the board carries the theory task and the items of the answers, never what is right", async () => {
            as("p1");
            await until("the new tasks on the board", async () => !!(await find("Only to read")) && !!(await find("Service and port")), 60_000);
            const theory = await find("How to read a log");
            expect(theory.Snapshot.kind).toBe("theory");
            expect(theory.Snapshot.content?.map(block => block.type)).toEqual(["text", "image", "video", "embed", "file"]);
            expect([theory.Points, theory.Read]).toEqual([0, false]);
            expect(theory.Files).toEqual([]);
            const match = (await find("Service and port")).Snapshot.answer;
            expect(match.type).toBe("match");
            expect([match.left?.length, match.right?.length]).toEqual([2, 3]);
            expect((await find("One port")).Snapshot.answer.options).toHaveLength(3);
            expect(JSON.stringify((await pc.getOwnBoard(E)).Challenges.map(item => item.Snapshot))).not.toMatch(/"correct"|"pairs"/i);
            expect(await big(lesson)).toMatchObject({Total: 3, Solved: 0});
            expect(await big(reading)).toMatchObject({Total: 0, Solved: 0});
        });

        it("the picture is shown and the file of the theory task is downloaded", async () => {
            as("p1");
            const theory = await find("How to read a log");
            const shown = await get(pc.challengeMediaUrl(E, theory.EventChallengeID, image));
            expect([shown.status, shown.type]).toEqual([200, "image/png"]);
            const saved = await get(pc.challengeAttachmentUrl(E, theory.EventChallengeID, file));
            expect([saved.status, saved.text]).toEqual([200, fileText]);
        });

        it("the film is served in ranges, so that it can be sought", async () => {
            as("p1");
            const theory = await find("How to read a log");
            const part = await fetch(pc.challengeMediaUrl(E, theory.EventChallengeID, film), {headers: {Range: "bytes=4-11"}});
            expect([part.status, part.headers.get("content-type"), part.headers.get("content-range")]).toEqual([206, "video/mp4", "bytes 4-11/" + MP4.length]);
            expect(await part.text()).toBe("ftypisom");
        });

        it("a theory task is marked read, a repeat is fine", async () => {
            as("p1");
            const id = (await find("How to read a log")).EventChallengeID;
            await pc.markTheoryRead(E, id);
            await pc.markTheoryRead(E, id);
            expect((await find("How to read a log")).Read).toBe(true);
            expect(await big(lesson)).toMatchObject({Total: 3, Solved: 0});
        });

        const ids = (items: {id: string; text: string}[] | undefined, ...texts: string[]) => texts.map(text => items!.find(item => item.text === text)!.id);
        type Board = Awaited<ReturnType<typeof find>>;
        const pairs = (task: Board, ...values: [string, string][]) => ({Matches: values.map(([l, r]) => ({Left: ids(task.Snapshot.answer.left, l)[0], Right: ids(task.Snapshot.answer.right, r)[0]}))});

        it("a wrong choice spends an attempt, is read back in words and never says what is right", async () => {
            as("p2");
            const one = await find("One port");
            const limit = one.MaxAttempts;
            expect((await send(one.EventChallengeID, {Options: ids(one.Snapshot.answer.options, "21")})).Correct).toBe(false);
            const after = await find("One port");
            expect(lastAnswerText(one.Snapshot.answer, after.LastAnswer!.Answer)).toBe("21");
            if (limit !== null) expect(after.AttemptsLeft).toBe(limit - 1);
            if (limit === 1) await refused(send(one.EventChallengeID, {Options: ids(one.Snapshot.answer.options, "22")}), 409, 1939);

            const match = await find("Service and port");
            expect((await send(match.EventChallengeID, pairs(match, ["SSH", "80"], ["HTTP", "22"]))).Correct).toBe(false);
            const wrong = (await find("Service and port")).LastAnswer;
            expect(lastAnswerText(match.Snapshot.answer, wrong!.Answer).split("\n").sort()).toEqual(["HTTP — 22", "SSH — 80"]);
        });

        it("one option, several options and matching are answered by the ids of the items", async () => {
            as("p1");
            const one = await find("One port");
            await refused(send(one.EventChallengeID, {Options: [randomUUID()]}), 400, 1942);
            expect((await send(one.EventChallengeID, {Options: ids(one.Snapshot.answer.options, "22")})).Correct).toBe(true);

            const many = await find("Many signs");
            expect((await send(many.EventChallengeID, {Options: ids(many.Snapshot.answer.options, "new names each second", "401 in a row")})).Correct).toBe(true);

            const match = await find("Service and port");
            await refused(send(match.EventChallengeID, pairs(match, ["SSH", "22"], ["HTTP", "22"])), 400, 1942);
            expect((await send(match.EventChallengeID, pairs(match, ["SSH", "22"], ["HTTP", "80"]))).Correct).toBe(true);

            expect(await big(lesson)).toMatchObject({Total: 3, Solved: 3});
        });
    });
}
