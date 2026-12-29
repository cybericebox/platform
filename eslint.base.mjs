// What the lint configs of the sites (<site>/eslint.config.mjs) share. Data only, no imports: each site keeps its own
// plugins and its own exceptions.

// The browser's own tooltip (the `title` attribute) is not ours. It is banned on HTML elements (an iframe needs its
// title for accessibility) and on the components that pass it on to the DOM (`components`, a regexp alternation).
export const DOM_COMPONENTS =
  "Link|Button|Input|PasswordInput|Textarea|Label|Badge|Checkbox|Switch|Table(Head|Row|Cell)?|SelectTrigger|DialogTrigger|DialogContent|DropdownMenu(Trigger|Content|Item|Label|CheckboxItem|RadioItem|SubTrigger)|Popover(Trigger|Content)"

export function noNativeTitle(hint, components = DOM_COMPONENTS) {
  const message = `No native title tooltips. For text cut off by an ellipsis use data-overflow-tip={text}; for a hint use ${hint} (and keep aria-label on icon buttons).`
  return [
    "error",
    { selector: "JSXOpeningElement[name.name=/^[a-z]/][name.name!='iframe'] > JSXAttribute[name.name='title']", message },
    { selector: `JSXOpeningElement[name.name=/^(${components})$/] > JSXAttribute[name.name='title']`, message },
  ]
}

// React 19 modernization suggestions for existing components, not regressions of the dependency upgrade.
export const REACT19_RULES = {
  "@eslint-react/no-forward-ref": "off",
  "@eslint-react/naming-convention-ref-name": "off",
  "@eslint-react/no-array-index-key": "off",
  "@eslint-react/set-state-in-effect": "off",
  "@eslint-react/no-use-context": "off",
  "@eslint-react/use-state": "off",
  "@eslint-react/no-context-provider": "off",
  "@eslint-react/naming-convention-id-name": "off",
  "@eslint-react/exhaustive-deps": "off", // Covered by react-hooks/exhaustive-deps.
}
