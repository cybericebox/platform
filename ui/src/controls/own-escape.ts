// A small field or list open inside a dialog (the link row of an editor, a list of suggestions) closes on Esc alone. A Radix
// dialog hears the key before the field does, so the field marks itself and every dialog of the sites asks here first.
// Radix's own menus and popovers need no mark: their layers already close one by one.

/** Goes on the element that is open; its own onKeyDown closes it. */
export const ownEscape = { "data-own-escape": "" }

/** Whether the Esc belongs to something open inside the dialog. */
export function escapeIsOwned(event: KeyboardEvent): boolean {
  if (event.target instanceof Element && event.target.closest("[data-own-escape]")) return true
  // The list under the caret of an editor: the focus stays in the text.
  return document.querySelector("[data-typeahead-menu]") !== null
}
