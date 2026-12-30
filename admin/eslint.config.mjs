import js from "@eslint/js"
import eslintReact from "@eslint-react/eslint-plugin"
import nextPlugin from "@next/eslint-plugin-next"
import reactHooks from "eslint-plugin-react-hooks"
import globals from "globals"
import tseslint from "typescript-eslint"
import { noNativeTitle, REACT19_RULES } from "../eslint.base.mjs"

// TypeScript 7 runs the build check; the TypeScript 6 API powers typescript-eslint.
const noTitle = noNativeTitle("our tooltip component")

const eslintConfig = tseslint.config(
  {
    ignores: [
      ".next/**",
      "out/**",
      "out-en/**",
      "build/**",
      "node_modules/**",
      ".claude/worktrees/**",
      ".worktrees/**",
      "src/styles/ds/**",
      "next-env.d.ts",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    ...eslintReact.configs["recommended-typescript"],
  },
  nextPlugin.configs["core-web-vitals"],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "no-restricted-syntax": noTitle,
      ...REACT19_RULES,
    },
  },
  {
    // HTML is either the fixed theme bootstrap or sanitized with DOMPurify.
    files: [
      "src/app/layout.tsx",
      "src/components/notifications/NotificationPopIn.tsx",
      "src/components/notifications/editor/InAppPreview.tsx",
      "src/components/shell/BannerStack.tsx",
      "src/components/shell/InboxButton.tsx",
    ],
    rules: { "@eslint-react/dom-no-dangerously-set-innerhtml": "off" },
  },
  {
    // These two redirects intentionally cross to the separate ID frontend.
    files: ["src/components/shell/AdminShell.tsx", "src/components/shell/TopBar.tsx"],
    rules: { "@next/next/no-location-assign-relative-destination": "off" },
  },
)

export default eslintConfig
