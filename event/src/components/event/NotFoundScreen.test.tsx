import {describe, expect, it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";

import own_uk from "../../../messages/uk.json"
import common_uk from "../../../../ui/messages/common.uk.json"
import shared_uk from "../../../../ui/messages/uk.json"
import own_en from "../../../messages/en.json"
import common_en from "../../../../ui/messages/common.en.json"
import shared_en from "../../../../ui/messages/en.json"
import {EventBrandProvider} from "./EventBrandLogo";
import {InsideContext} from "./insideFrame";
import {NotFoundScreen} from "./NotFoundScreen";

const uk = { ...common_uk, ...shared_uk, ...own_uk }
const en = { ...common_en, ...shared_en, ...own_en }

describe("NotFoundScreen", () => {
    it("shows the event logo and name when the event is known", () => {
        const html = renderToStaticMarkup(<EventBrandProvider logoURL="https://cdn.example/logo.png" name="Кубок CTF"><NotFoundScreen /></EventBrandProvider>);
        expect(html).toContain('src="https://cdn.example/logo.png"');
        expect(html).toContain("Кубок CTF");
        expect(html).not.toContain("crest.webp");
        expect(html).toContain("Сторінку не знайдено");
        expect(html).toContain(uk["error.notFoundDescription"]);
        expect(html).toContain('href="/"');
        expect(html).toContain(">На головну<");
        expect(html).toContain(">Назад<");
        expect(html).toContain("ib-error--page");
        expect(html).toContain('data-state-picture="notfound"');
    });

    it("falls back to the crest and the wordmark when the event is unknown", () => {
        const html = renderToStaticMarkup(<NotFoundScreen />);
        expect(html).toContain("crest.webp");
        expect(html).toContain("Cyber\u00A0ICE\u00A0Box");
        expect(html).toContain(">Назад<");
    });

    it("takes a context title and body, and the block variant is not full page", () => {
        const html = renderToStaticMarkup(<NotFoundScreen block title="Шаблон не знайдено" body="Такого шаблону немає." />);
        expect(html).toContain("Шаблон не знайдено");
        expect(html).toContain("Такого шаблону немає.");
        expect(html).toContain("ib-error--block");
        expect(html).not.toContain("ib-error__footer");
    });

    it("inside the event the way on is the tasks, not the main page", () => {
        const html = renderToStaticMarkup(<InsideContext.Provider value="site"><NotFoundScreen block /></InsideContext.Provider>);
        expect(html).toContain('href="/challenges"');
        expect(html).toContain(">Відкрити завдання<");
        expect(html).not.toContain(">На головну<");
    });

    it("in the panel the way home is the panel's first page", () => {
        const html = renderToStaticMarkup(<InsideContext.Provider value="panel"><NotFoundScreen block /></InsideContext.Provider>);
        expect(html).toContain('href="/manage"');
        expect(html).toContain(">На головну<");
    });

    it("has the texts in both catalogs", () => {
        for (const key of ["error.notFound", "error.notFoundDescription", "error.goHome", "manage.notifications.templateNotFoundTitle"] as const) {
            expect(uk[key]).toBeTruthy();
            expect(en[key]).toBeTruthy();
        }
    });
});
