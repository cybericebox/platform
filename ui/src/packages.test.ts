// @vitest-environment node
// Every site's image installs only its own workspace and this one (npm ci --workspace <site> --workspace
// @cybericebox/ui). A package imported here and declared nowhere there is "Module not found" in that image only:
// a full checkout has it hoisted from another site.
import {readdirSync, readFileSync} from "node:fs";
import path from "node:path";
import {describe, expect, it} from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SITES = ["id", "admin", "exercises", "event"];
type Manifest = {name: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string>};
const manifest = (folder: string) => JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8")) as Manifest;

const sources = readdirSync(import.meta.dirname, {recursive: true, encoding: "utf8"})
    .filter(file => /\.(ts|tsx)$/.test(file) && !/\.test\.|\.d\.ts$/.test(file));
// from "x", import "x", import("x"), require("x"): bare names only, not paths and not the @ui / @host / @ aliases.
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*)(?:\/[^"'\s]*)?["']/g;
const imported = new Set(sources.flatMap(file => [...readFileSync(path.join(import.meta.dirname, file), "utf8").matchAll(IMPORT)].map(match => match[1]!))
    .filter(name => !/^@(ui|host)\//.test(name) && !name.startsWith("node:")));

describe("the packages of the shared components", () => {
    const ui = manifest("ui");

    it("declares every package it imports", () => {
        expect(imported.size).toBeGreaterThan(5);
        expect([...imported].filter(name => !ui.dependencies?.[name] && !ui.peerDependencies?.[name]).sort()).toEqual([]);
    });

    it.each(SITES)("%s has every peer and no other version of a shared package", site => {
        const own = manifest(site).dependencies ?? {};
        expect(Object.keys(ui.peerDependencies ?? {}).filter(name => !own[name])).toEqual([]);
        expect(Object.entries(ui.dependencies ?? {}).filter(([name, version]) => own[name] && own[name] !== version)).toEqual([]);
    });

    it.each(SITES)("the image of %s installs this workspace", site => {
        const dockerfile = readFileSync(path.join(ROOT, site, "deploy/Dockerfile"), "utf8");
        expect(dockerfile).toContain(`npm ci --workspace ${manifest(site).name} --workspace ${ui.name}`);
    });
});
