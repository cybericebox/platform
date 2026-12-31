"use client"

import { Fragment, createContext, useContext, useEffect, useState, useSyncExternalStore, type MouseEvent, type ReactElement, type ReactNode, type Ref } from "react"
import Link from "next/link"
import { ArrowLeft, ChevronDown, ExternalLink, PanelLeftClose, PanelLeftOpen, Pin, PinOff, X, type LucideIcon } from "lucide-react"
import { HoverTooltip } from "@host/components/ui/hover-tooltip"
import { functionalAllowed } from "@host/lib/consent"
import "./side-menu.css"

// The one side menu of the panels: a site gives its head and its list, the mechanism is here.
export type SideItem = {
  href: string
  label: string
  icon: LucideIcon
  current?: boolean
  // Leaves the app: a full navigation, marked with an arrow.
  external?: boolean
  // Another site that opens in a new tab; the words say so to a screen reader.
  newTab?: string
  // What stands after the name: a count, a mark.
  trail?: ReactNode
  // The row is an action of the page, not a place: a button, and the address only names it.
  onSelect?: () => void
  // The full text shown when the name is cut off.
  overflowTip?: string
  className?: string
  dividerBefore?: boolean
  dividerAfter?: boolean
}

export type SideGroup = {
  id: string
  label: string
  icon: LucideIcon
  items: SideItem[]
  // Rows of the site's own below the items.
  extra?: ReactNode
}

// The way back to where the person came from. The label is a whole phrase.
export type SideBack = { href: string; label: string; ariaLabel?: string }

type Props = {
  ariaLabel: string
  navLabel: string
  // The mark and the name at the top; a function when it depends on the folding.
  head: ReactNode | ((folded: boolean) => ReactNode)
  // What stands under the mark and the name (a status, a countdown): outside their row, so that the row's button stays
  // on their middle line whatever stands here.
  headUnder?: ReactNode | ((folded: boolean) => ReactNode)
  items: SideItem[]
  // A plain item may stand among the groups (a product of one page).
  groups?: (SideGroup | SideItem)[]
  // The group of the current page: it opens by itself on every navigation.
  activeGroupID?: string | null
  pathname: string
  // Every group stays open (a person who has a single page).
  allOpen?: boolean
  // Rows of the site's own at the end of the list.
  extra?: ReactNode
  // Rows of the site's own at the bottom, over the way back, the inbox and the account.
  foot?: ReactNode
  back?: SideBack | null
  // The bottom pinned in ruled parts: the site's own rows, then the way back and the inbox with the account, each of
  // the two under a line from edge to edge. No line stands over the site's rows.
  ruledFoot?: boolean
  // The inbox and the account, at the bottom.
  account?: ReactNode
  // A wide screen: the menu can be folded to icons, the choice is kept under this key.
  foldable?: boolean
  // The page needs the room: a wide screen shows icons, without touching the kept choice; unfolding lasts this page.
  compact?: boolean
  storageKey: string
  // pin / unpin: between a phone and a wide screen, keeping the opened menu beside the page.
  labels: { fold: string; unfold: string; close: string; pin: string; unpin: string }
  onNavigate?: () => void
  // Shows the close button of the phone menu.
  onClose?: () => void
  closeClassName?: string
  closeIconClassName?: string
  // A tooltip on the close button.
  closeTip?: boolean
  className?: string
  asideRef?: Ref<HTMLElement>
  // The phone menu is a modal dialog while it is open.
  modal?: boolean
  idPrefix?: string
}

function readFolded(key: string): boolean {
  try { return window.localStorage.getItem(key) === "1" } catch { return false }
}
function keepFolded(key: string, folded: boolean) {
  if (!functionalAllowed()) return
  try { if (folded) window.localStorage.setItem(key, "1"); else window.localStorage.removeItem(key) } catch { /* Blocked storage: the choice lives until a reload. */ }
}

// Between a phone and a wide screen the page needs the room: the menu is icons, and opens over the page.
const WIDE_FROM = "(min-width: 768px)", ROOMY_FROM = "(min-width: 1100.02px)"
function useTablet(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const lists = window.matchMedia ? [WIDE_FROM, ROOMY_FROM].map((query) => window.matchMedia(query)) : []
      lists.forEach((list) => list.addEventListener("change", notify))
      return () => lists.forEach((list) => list.removeEventListener("change", notify))
    },
    () => !!window.matchMedia && window.matchMedia(WIDE_FROM).matches && !window.matchMedia(ROOMY_FROM).matches,
    () => false,
  )
}

// Whether the menu a row stands in is folded to icons: a site's own row names itself in a tooltip only then.
const Folded = createContext(false)
export const useSideMenuFolded = () => useContext(Folded)

// The name of an item beside its icon while the menu is folded.
function FoldedTip({ text, children }: { text: string; children: ReactElement<{ "aria-describedby"?: string }> }) {
  return text ? <HoverTooltip text={text} side="right">{children}</HoverTooltip> : children
}

// The words of a row at the bottom of a folded menu: the person's name on the account, else the row's own.
const accountTip = (target: HTMLElement) => target.querySelector(".ib-admin-side__person b, .ib-admin-side__label")?.textContent || target.getAttribute("aria-label") || ""

export function SideMenu({ ariaLabel, navLabel, head, headUnder, items, groups = [], activeGroupID = null, pathname, allOpen, extra, foot, back, ruledFoot, account, foldable = false, compact = false, storageKey, labels, onNavigate, onClose, closeClassName = "ib-admin-side__close", closeIconClassName = "h-5 w-5", closeTip = false, className, asideRef, modal, idPrefix = "side-group" }: Props) {
  const [stored, setStored] = useState(() => foldable && readFolded(storageKey))
  // On a tablet the wide screen's choice is neither read nor written: the menu starts as icons, opens over the page and
  // closes after a choice; only keeping it beside the page is remembered, apart.
  const tablet = useTablet() && foldable
  const pinKey = `${storageKey}.tablet`
  const [pinned, setPinned] = useState(() => foldable && readFolded(pinKey))
  const [opened, setOpened] = useState(false)
  const overlay = tablet && opened && !pinned
  const [unfolded, setUnfolded] = useState(false)
  if (!compact && unfolded) setUnfolded(false)
  const folded = foldable && (tablet ? !pinned && !opened : compact ? !unfolded : stored)
  const fold = (next: boolean) => {
    if (compact && !tablet) { setUnfolded(!next); return }
    if (!tablet) { setStored(next); keepFolded(storageKey, next); return }
    setOpened(!next)
    if (next) pin(false)
  }
  const pin = (next: boolean) => { setPinned(next); keepFolded(pinKey, next); setOpened(!next && opened) }
  useEffect(() => {
    if (!overlay) return
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpened(false) }
    document.addEventListener("keydown", escape)
    return () => document.removeEventListener("keydown", escape)
  }, [overlay])
  // A tap beside the menu lands on its own shade (side-menu.css); a tap on a link is a choice made.
  const closeOverlay = (event: MouseEvent<HTMLElement>) => {
    if (!overlay) return
    const target = event.target as Element
    const beside = target === event.currentTarget && event.clientX > event.currentTarget.getBoundingClientRect().right
    if (beside || target.closest("a[href], [data-side-select]")) setOpened(false)
  }
  // The reader can still open or close any group by hand.
  const [openGroupID, setOpenGroupID] = useState<string | null>(activeGroupID)
  const [seenPathname, setSeenPathname] = useState(pathname)
  if (seenPathname !== pathname) {
    setSeenPathname(pathname)
    setOpened(false)
    if (activeGroupID) setOpenGroupID(activeGroupID)
  }
  const under = typeof headUnder === "function" ? headUnder(folded) : headUnder
  const tip = (text: string) => folded ? text : ""
  const foldLabel = folded ? labels.unfold : labels.fold
  const pinLabel = pinned ? labels.unpin : labels.pin

  const row = (item: SideItem, onClick?: () => void) => {
    const content = <>
      <item.icon aria-hidden="true" />
      <span className="ib-admin-side__label" data-overflow-tip={item.overflowTip}>{item.label}</span>
      {item.trail}
      {item.external && <ExternalLink aria-hidden="true" className="!h-3.5 !w-3.5 text-[var(--ib-on-brand-3)]" />}
      {item.newTab && <span className="sr-only">{item.newTab}</span>}
    </>
    const rowClass = item.className ? `ib-admin-side__item ${item.className}` : "ib-admin-side__item"
    if (item.onSelect) return <button type="button" data-side-select className={rowClass} onClick={() => { onClick?.(); item.onSelect?.() }}>{content}</button>
    return item.external
      ? <a className={rowClass} href={item.href} {...(item.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{content}</a>
      : <Link className={rowClass} href={item.href} aria-current={item.current ? "page" : undefined} onClick={onClick}>{content}</Link>
  }

  return (
    <aside ref={asideRef} data-folded={folded || undefined} data-overlay={overlay || undefined} onClick={closeOverlay} className={className ? `ib-admin-side ${className}` : "ib-admin-side"} aria-label={ariaLabel} role={modal ? "dialog" : undefined} aria-modal={modal || undefined}>
      <div className="ib-admin-side__head">
        <div className="ib-admin-side__row">
        {typeof head === "function" ? head(folded) : head}
        {tablet && !folded && <HoverTooltip text={pinLabel} side="right"><button type="button" onClick={() => pin(!pinned)} aria-pressed={pinned} aria-label={pinLabel} className="ib-admin-side__fold">{pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button></HoverTooltip>}
        {/* On a tablet the opened menu has no button to fold it: a tap beside it or Esc does, the pin lets a kept one go. */}
        {foldable && !(tablet && !folded) && <HoverTooltip text={foldLabel} side="right"><button type="button" onClick={() => fold(!folded)} aria-expanded={!folded} aria-label={foldLabel} className="ib-admin-side__fold">{folded ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}</button></HoverTooltip>}
        {onClose && <HoverTooltip text={labels.close} off={!closeTip}><button type="button" onClick={onClose} aria-label={labels.close} className={closeClassName}><X aria-hidden="true" className={closeIconClassName} /></button></HoverTooltip>}
        </div>
        {!!under && <div className="ib-admin-side__under">{under}</div>}
      </div>
      <nav className="ib-admin-side__nav" aria-label={navLabel}>
        {items.map((item) => <Fragment key={item.href}>
          <FoldedTip text={tip(item.label)}>{row(item, onNavigate)}</FoldedTip>
          {item.dividerAfter && <hr className="ib-admin-side__rule" />}
        </Fragment>)}
        {groups.map((group) => {
          if (!("items" in group)) return <FoldedTip key={group.href} text={tip(group.label)}>{row(group, () => { setOpenGroupID(null); onNavigate?.() })}</FoldedTip>
          const isOpen = !folded && (allOpen || openGroupID === group.id)
          return (
            <section className="ib-admin-side__section" key={group.id} >
              <FoldedTip text={tip(group.label)}><button className="ib-admin-side__item ib-admin-side__heading" type="button" aria-expanded={isOpen} aria-controls={`${idPrefix}-${group.id}`} data-current={(folded && group.id === activeGroupID) || undefined}
                onClick={() => { if (folded) { fold(false); setOpenGroupID(group.id) } else setOpenGroupID((current) => current === group.id ? null : group.id) }}>
                <group.icon aria-hidden="true" /><span className="ib-admin-side__label !whitespace-normal leading-tight">{group.label}</span><ChevronDown aria-hidden="true" />
              </button></FoldedTip>
              <div id={`${idPrefix}-${group.id}`} className="ib-admin-side__items" hidden={!isOpen}>
                {group.items.map((item, index) => <Fragment key={item.href}>
                  {item.dividerBefore && index > 0 && <hr className="ib-admin-side__divider" />}
                  {row(item, () => { setOpenGroupID(group.id); onNavigate?.() })}
                </Fragment>)}
                {group.extra}
              </div>
            </section>
          )
        })}
        {extra}
      </nav>
      {/* The bottom is one block under one line, the same on every site: the site's own rows, the way back, the inbox, the account. */}
      {(foot || back || account) && <Folded.Provider value={folded}><div className={ruledFoot ? "ib-admin-side__foot is-ruled" : "ib-admin-side__foot"}>
        {foot}
        {ruledFoot && back && <hr className="ib-admin-side__line" />}
        {back && <FoldedTip text={tip(back.label)}><a className="ib-admin-side__item" href={back.href} aria-label={back.ariaLabel}><ArrowLeft aria-hidden="true" /><span className="ib-admin-side__label">{back.label}</span></a></FoldedTip>}
        {ruledFoot && !!account && <hr className="ib-admin-side__line" />}
        {!!account && <HoverTooltip className="contents" side="right" text="" delegate=".ib-admin-side__item, .ib-admin-side__user" textForTarget={accountTip} off={!folded} controls>
          <div className="contents">{account}</div>
        </HoverTooltip>}
      </div></Folded.Provider>}
    </aside>
  )
}
