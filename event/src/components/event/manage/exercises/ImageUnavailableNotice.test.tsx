// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";

vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import en from "../../../../../messages/en.json";
import uk from "../../../../../messages/uk.json";
import {getImageAvailability} from "@/api/manageImages";
import {ImageUnavailableNotice} from "./ImageUnavailableNotice";

afterEach(cleanup);

const editURL = "https://exercises.test/detail?id=x1&event=e1";

describe("Image unavailable", () => {
    it("reads the availability response and keys it by attachment", async () => {
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({Status: {Code: 0}, Data: [
            {EventExerciseID: "a1", ExerciseID: "x1", ExerciseName: "Web", Unavailable: [{Image: "acme/web:1", Status: "unavailable", Reason: "needs_key"}]},
        ]}), {status: 200})) as typeof fetch;
        const map = await getImageAvailability("e1");
        expect(map.get("a1")?.[0]).toEqual({Image: "acme/web:1", Status: "unavailable", Reason: "needs_key"});
        expect(String((vi.mocked(globalThis.fetch).mock.calls[0] as unknown[])[0])).toBe("https://api.test/api/events/e1/manage/images/availability");
    });

    it("warns with the image and the reason, and offers to upload an archive", () => {
        render(<ImageUnavailableNotice items={[{Image: "acme/web:1", Status: "unavailable", Reason: "needs_key"}]} editURL={editURL} />);
        // A persistent notice, not an interruption.
        expect(screen.queryByRole("alert")).toBeNull();
        const notice = screen.getByRole("status");
        expect(notice.textContent).toContain("Образ недоступний");
        // The line is one message with the image and the reason as variables.
        expect(notice.querySelector("li")?.innerHTML).toBe("<code>acme/web:1</code> — приватний або не існує. Завантажте образ архівом у модулі в каталозі.");
        expect(screen.getByRole("link", {name: "Завантажити образ архівом"}).getAttribute("href")).toBe(editURL);
    });

    it("offers no link to someone who cannot edit the module, or for another reason", () => {
        render(<ImageUnavailableNotice items={[{Image: "acme/web:1", Status: "unavailable", Reason: "needs_key"}]} editURL={null} />);
        render(<ImageUnavailableNotice items={[{Image: "acme/db:1", Status: "unavailable", Reason: "unreachable"}]} editURL={editURL} />);
        expect(screen.queryByRole("link")).toBeNull();
    });

    it("words the image line through one message in both languages", () => {
        expect((uk as Record<string, string>)["manage.images.unavailableItem"]).toBe("{image} — {reason}");
        expect((en as Record<string, string>)["manage.images.unavailableItem"]).toBe("{image} — {reason}");
    });

    it("shows nothing when every image is available", () => {
        const {container} = render(<ImageUnavailableNotice items={[]} editURL={editURL} />);
        expect(container.innerHTML).toBe("");
    });
});
