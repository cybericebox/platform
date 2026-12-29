import {readFileSync, readdirSync} from "node:fs";
import {join, resolve} from "node:path";
import {describe, expect, it} from "vitest";

// People read «стенд»: no form of «лаб» stands in a Ukrainian text of any site («лабораторія», the service, stays).
const root = resolve(import.meta.dirname, "../../..");
const LAB = /(?<![\p{L}ʼ'])лаб(а|и|і|у|о|ою|ам|ами|ах|ів|ові|ом)?(?![\p{L}ʼ'])/iu;
const files = ["event/messages", "admin/messages", "exercises/messages", "id/messages", "ui/messages", "ui/errors"]
    .flatMap(dir => readdirSync(join(root, dir)).filter(name => /(^|\.)uk\.json$/.test(name)).map(name => `${dir}/${name}`));

describe("no «лаба» in what people read", () => {
    it("finds the forms and leaves the other words", () => {
        for (const text of ["Лаби розгорнуться", "в лабах", "цієї лаби.", "«лаба»"]) expect(LAB.test(text), text).toBe(true);
        for (const text of ["Лабораторії", "Лабіринт", "Слабкий"]) expect(LAB.test(text), text).toBe(false);
    });

    it.each(files)("%s", file => {
        const wrong = readFileSync(join(root, file), "utf8").split("\n").filter(line => LAB.test(line));
        expect(wrong).toEqual([]);
    });
});
