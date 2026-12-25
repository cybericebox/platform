import {fileURLToPath} from "node:url";
import {configDefaults, defineConfig} from "vitest/config";

// The contract tests: the real src/api functions (and their schemas) against a real backend. Run by `mise run contract`,
// never by `npm test`: the files end in .contract.ts, which the default run does not collect.
export default defineConfig({
    resolve: {alias: {"@": fileURLToPath(new URL("./src", import.meta.url))}},
    test: {
        include: ["tests/contract/**/*.contract.ts"],
        exclude: [...configDefaults.exclude, "**/.worktrees/**", "**/.claude/worktrees/**"],
        setupFiles: ["./tests/contract/lib/setup.ts"],
        // One story in one file, in order; one run at a time.
        fileParallelism: false,
        testTimeout: 120000, hookTimeout: 120000,
        env: {
            TZ: "Europe/Kyiv",
            NEXT_PUBLIC_DOMAIN: "example.test",
            NEXT_PUBLIC_SUPPORT_EMAIL: "support@example.test",
            NEXT_PUBLIC_COOKIES_URL: "https://example.test/cookies",
            NEXT_PUBLIC_TERMS_URL: "https://example.test/terms",
            NEXT_PUBLIC_PRIVACY_URL: "https://example.test/privacy",
            NEXT_PUBLIC_MAIN_SITE_URL: "https://example.test",
        },
    },
});
