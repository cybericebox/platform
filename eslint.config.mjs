import js from "@eslint/js"
import eslintReact from "@eslint-react/eslint-plugin"
import nextPlugin from "@next/eslint-plugin-next"
import globals from "globals"
import tseslint from "typescript-eslint"

// ESLint 10 flat config. eslint-config-next is not used: its bundled plugins
// (eslint-plugin-react / import / jsx-a11y) still cap at ESLint 9.
// typescript-eslint needs the TS 6 API — `typescript` is aliased to
// @typescript/typescript6, TS 7 lives in @typescript/native (see package.json).

// The browser's own tooltip (the `title` attribute) is not ours. It is banned on HTML elements (an iframe needs its
// title for accessibility) and on the components that pass it on to the DOM.
const NATIVE_TITLE_MESSAGE =
  "No native title tooltips. For text cut off by an ellipsis use data-overflow-tip={text}; for a hint use <Tooltip> (and keep aria-label on icon buttons)."
const DOM_COMPONENTS =
  "Link|Button|Input|PasswordInput|Label|Checkbox|DialogTrigger|DialogContent|DropdownMenu(Trigger|Content|Item|Label|CheckboxItem|RadioItem|SubTrigger)|Popover(Trigger|Content)"
const noNativeTitle = [
  "error",
  { selector: "JSXOpeningElement[name.name=/^[a-z]/][name.name!='iframe'] > JSXAttribute[name.name='title']", message: NATIVE_TITLE_MESSAGE },
  { selector: `JSXOpeningElement[name.name=/^(${DOM_COMPONENTS})$/] > JSXAttribute[name.name='title']`, message: NATIVE_TITLE_MESSAGE },
]

// A component takes t from useT(), so a switch of language renders it again; the t of the module is for helpers, which
// run while such a component renders. This reports the module's t called in the body of a component or a hook.
const componentT = {
  create(context) {
    const COMPONENT = /^(use[A-Z]|[A-Z][A-Za-z0-9]*[a-z])/
    const nameOf = (node) => node.id?.name ?? (node.parent.type === "CallExpression" ? node.parent.parent.id?.name : node.parent.id?.name)
    return {
      "ImportDeclaration[source.value='@/i18n/t'] ImportSpecifier[imported.name='t']"(specifier) {
        for (const variable of context.sourceCode.getDeclaredVariables(specifier)) {
          for (const { identifier } of variable.references) {
            const owner = context.sourceCode.getAncestors(identifier).find((node) => /Function/.test(node.type) && COMPONENT.test(nameOf(node) ?? ""))
            if (owner) context.report({ node: identifier, message: "In a component or a hook take t from useT() (@/i18n/useT): the module's t does not follow a switch of language." })
          }
        }
      },
    }
  },
}

/** @type {import("eslint").Linter.Config[]} */
const eslintConfig = tseslint.config(
  { ignores: [".next/**", "out/**", "node_modules/**", "next-env.d.ts", ".worktrees/**", ".claude/worktrees/**", "test-results/**", "playwright-report/**"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    ...eslintReact.configs["recommended-typescript"],
  },
  nextPlugin.configs["core-web-vitals"],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    linterOptions: {
      // Pre-existing // eslint-disable-next-line comments remain in place
      // for code that was written before this config existed; do not flag them.
      reportUnusedDisableDirectives: "off",
    },
    rules: {
      "no-restricted-syntax": noNativeTitle,

      // setState-in-effect idiom is pre-existing (data loading in effects).
      // Tracked for a follow-up cleanup.
      "@eslint-react/set-state-in-effect": "off",

      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    plugins: { i18n: { rules: { "component-t": componentT } } },
    rules: { "i18n/component-t": "error" },
  },
  // Suppress the @next/next/no-img-element warning in the brand Logo (pre-existing, intentional SVG use).
  {
    files: ["src/components/brand/Logo.tsx"],
    rules: {
      "@next/next/no-img-element": "off",
    },
  },
  // These Radix/shadcn wrappers intentionally retain the ref and context APIs
  // used throughout the app; React 19's alternatives are optional here.
  {
    files: ["src/components/ui/**/*.{ts,tsx}"],
    rules: {
      "@eslint-react/no-forward-ref": "off",
      "@eslint-react/no-context-provider": "off",
      "@eslint-react/no-use-context": "off",
    },
  },
)

export default eslintConfig
