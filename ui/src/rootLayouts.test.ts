// @vitest-environment node
// A browser extension (a spelling checker) puts attributes of its own on <body> before the page comes to life. React
// takes them for a mismatch and covers every page in development with its overlay, unless the body is excused.
import {readFileSync} from "node:fs";
import path from "node:path";
import {expect, it} from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");

it.each(["id", "admin", "exercises", "event"])("the body of %s is excused from foreign attributes", site => {
    for (const file of ["layout.tsx", "global-error.tsx"]) {
        const bodies = readFileSync(path.join(ROOT, site, "src/app", file), "utf8").match(/<body\b[^>]*>/g) ?? [];
        expect(bodies, file).toHaveLength(1);
        expect(bodies[0], file).toContain("suppressHydrationWarning");
    }
});
