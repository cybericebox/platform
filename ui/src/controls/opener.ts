// Who opened a dialog, to hand the keyboard back to. An item of a menu is gone once the menu closes, so the button that
// opened the menu stands for it.
export function openerOf(): HTMLElement | null {
  if (typeof document === "undefined") return null
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return null
  const menu = active.closest("[role=menu]")?.getAttribute("aria-labelledby")
  return (menu && document.getElementById(menu)) || active
}
