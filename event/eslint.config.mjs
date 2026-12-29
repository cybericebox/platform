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
      "build/**",
      "node_modules/**",
      ".worktrees/**",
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
    // Every user-facing string comes from messages/*.json through t(); a Cyrillic
    // literal in source is UI text that bypassed the catalogs.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}", "src/**/fixtures/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...["Literal[value=/[\\u0400-\\u04FF]/]", "TemplateElement[value.raw=/[\\u0400-\\u04FF]/]", "JSXText[value=/[\\u0400-\\u04FF]/]"].map((selector) => ({
          selector,
          message: "Move UI text to messages/{uk,en}.json and render it with t().",
        })),
      ],
    },
  },
)

export default eslintConfig
