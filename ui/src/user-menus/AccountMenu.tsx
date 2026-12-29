"use client"

// Part of the shared user menus: the same bytes in every frontend (core.sha256.json). Change it in all five.

// The account menu: the same header, order, sizes, icons and dividers on every site. A site passes only what to show:
// identity, links, its own items, the feedback link, the cookie panel and sign-out.

import { cloneElement, useId, useRef, useState, type ReactElement, type ReactNode } from "react"
import * as Menu from "@radix-ui/react-dropdown-menu"
import { ChevronDown, ExternalLink, Languages, MessageSquare, Monitor, Moon, Sun, type LucideIcon } from "lucide-react"

import { ACCOUNT_MENU_ICON_PROPS, ACCOUNT_MENU_ICONS, ACCOUNT_MENU_LABELS, type AccountLink } from "@host/components/user-menus/accountLinks"
import { useCloseFocus } from "./closeFocus"
import { useHeaderText, useLanguageChoice, useThemeChoice } from "@host/components/user-menus/site"
import "./user-menus.css"

const THEMES: { value: string; icon: LucideIcon; label: string }[] = [
  { value: "light", icon: Sun, label: "theme.light" },
  { value: "dark", icon: Moon, label: "theme.dark" },
  { value: "system", icon: Monitor, label: "theme.system" },
]

/** A site's own item: a plain link (href), the site's link element, or an action. */
export type HeaderMenuItem = {
  key: string
  label: string
  icon?: LucideIcon
  href?: string
  /** Another site that opens in a new tab; the words say so to a screen reader. */
  newTab?: string
  element?: ReactElement<{ children?: ReactNode }>
  onSelect?: () => void
}

export type AccountMenuProps = {
  name: string
  /** The second line under the name: the address, or a site's own note. */
  detail?: string
  /** A line under the identity on a phone, for what the bar has no room to say (read-only access). */
  phoneNote?: string
  picture?: string
  initials: ReactNode
  /** Links to the other sites of the platform (accountLinks). */
  links: (AccountLink & { newTab?: boolean })[]
  /** The site's own groups, after the links, each behind its own divider. */
  extra?: HeaderMenuItem[][]
  theme?: boolean
  /** The site's mail link; it gets the icon and the label as children. */
  feedback?: ReactElement<{ children?: ReactNode }>
  /** The cookie policy the link points at; with JS the consent panel opens instead. */
  cookiesHref?: string
  onCookies: () => void
  onSignOut: () => void
  /** A failed action of the menu, shown under it. */
  error?: string
  /** A site's own trigger (the event's participant sidebar). */
  trigger?: ReactElement
  side?: "top" | "bottom"
  align?: "start" | "end"
}

function Face({ icon: Icon, label }: { icon?: LucideIcon; label: string }) {
  return <>{Icon && <Icon {...ACCOUNT_MENU_ICON_PROPS} />}<span className="ib-head-menu__label">{label}</span></>
}

function Item({ item }: { item: HeaderMenuItem }) {
  const face = <Face icon={item.icon} label={item.label} />
  if (item.element) return <Menu.Item asChild className="ib-head-menu__item" onSelect={item.onSelect}>{cloneElement(item.element, {}, face)}</Menu.Item>
  if (item.href) return <Menu.Item asChild className="ib-head-menu__item" onSelect={item.onSelect}><a href={item.href} {...(item.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{face}{item.newTab && <><ExternalLink {...ACCOUNT_MENU_ICON_PROPS} className="ib-head-menu__chevron" /><span className="sr-only">{item.newTab}</span></>}</a></Menu.Item>
  return <Menu.Item className="ib-head-menu__item" onSelect={item.onSelect}>{face}</Menu.Item>
}

// A row that shows the current choice and opens the list of choices under itself (one of many: a dot marks it).
function Choice({ icon: Icon, label, current, value, options, onValueChange, open, onOpenChange }: {
  icon: LucideIcon
  label: string
  current: ReactNode
  value: string
  options: { value: string; content: ReactNode }[]
  onValueChange: (value: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const choicesId = useId()
  const triggerRef = useRef<HTMLDivElement>(null)
  return <>
    <Menu.Item
      ref={triggerRef}
      className="ib-head-menu__item"
      aria-expanded={open}
      aria-controls={choicesId}
      onSelect={(event) => { event.preventDefault(); onOpenChange(!open) }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); onOpenChange(true) }
        if (event.key === "ArrowLeft") { event.preventDefault(); onOpenChange(false) }
      }}
    >
      <Icon {...ACCOUNT_MENU_ICON_PROPS} />
      <span className="ib-head-menu__label">{label}</span>
      <span className="ib-head-menu__current">{current}</span>
      <ChevronDown {...ACCOUNT_MENU_ICON_PROPS} className="ib-head-menu__chevron" />
    </Menu.Item>
    {open && <Menu.RadioGroup
      id={choicesId}
      aria-label={label}
      value={value}
      onValueChange={onValueChange}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault()
          onOpenChange(false)
          triggerRef.current?.focus()
        }
      }}
    >
      {options.map((option) => (
        <Menu.RadioItem key={option.value} value={option.value} className="ib-head-menu__item ib-head-menu__option">
          <span aria-hidden="true" className="ib-head-menu__dot" />
          {option.content}
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>}
  </>
}

export function AccountMenu({ name, detail, phoneNote, picture, initials, links, extra = [], theme = true, feedback, cookiesHref, onCookies, onSignOut, error, trigger, side = "bottom", align = "end" }: AccountMenuProps) {
  const { t } = useHeaderText()
  const [themeValue, setTheme] = useThemeChoice()
  const language = useLanguageChoice()
  const closeFocus = useCloseFocus()
  // the one open list of choices: theme or language
  const [expanded, setExpanded] = useState<"theme" | "language" | null>(null)
  const current = THEMES.find((option) => option.value === themeValue) ?? THEMES[2]

  const groups: ReactNode[] = []
  if (links.length) groups.push(links.map((link) => <Item key={link.key} item={{ key: link.key, label: t(ACCOUNT_MENU_LABELS[link.key]), icon: ACCOUNT_MENU_ICONS[link.key], href: link.href, newTab: link.newTab ? t("ui.link.newTab") : undefined }} />))
  for (const group of extra) if (group.length) groups.push(group.map((item) => <Item key={item.key} item={item} />))
  if (theme || language) groups.push(<>
    {theme && <Choice
      icon={current.icon} label={t("theme.label")} current={t(current.label)} value={current.value} onValueChange={setTheme}
      open={expanded === "theme"} onOpenChange={(open) => setExpanded(open ? "theme" : null)}
      options={THEMES.map(({ value, icon: Icon, label }) => ({ value, content: <><Icon {...ACCOUNT_MENU_ICON_PROPS} /><span className="ib-head-menu__label">{t(label)}</span></> }))}
    />}
    {language && <Choice
      icon={Languages} label={language.label}
      current={<span lang={language.value}>{language.options.find((option) => option.value === language.value)?.label}</span>}
      value={language.value} onValueChange={language.choose}
      open={expanded === "language"} onOpenChange={(open) => { if (open) language.preload(); setExpanded(open ? "language" : null) }}
      options={language.options.map((option) => ({ value: option.value, content: <span lang={option.value} className="ib-head-menu__label">{option.label}</span> }))}
    />}
  </>)
  groups.push(<>
    {feedback && <Menu.Item asChild className="ib-head-menu__item">{cloneElement(feedback, {}, <Face icon={MessageSquare} label={t("feedback.link")} />)}</Menu.Item>}
    {/* A link to the cookie policy. With JS only the navigation is cancelled (on the native event, so the menu still
        sees the select and closes); the panel opens once focus is back on the trigger. */}
    <Menu.Item asChild className="ib-head-menu__item" onSelect={() => { window.setTimeout(onCookies, 0) }}>
      <a href={cookiesHref} data-manual-draft-navigation aria-label={t(ACCOUNT_MENU_LABELS.cookiesAria)} onClick={(event) => event.nativeEvent.preventDefault()}>
        <Face icon={ACCOUNT_MENU_ICONS.cookies} label={t(ACCOUNT_MENU_LABELS.cookies)} />
      </a>
    </Menu.Item>
  </>)
  groups.push(<Menu.Item className="ib-head-menu__item" onSelect={onSignOut}><Face icon={ACCOUNT_MENU_ICONS.signOut} label={t(ACCOUNT_MENU_LABELS.signOut)} /></Menu.Item>)

  return <Menu.Root onOpenChange={(open) => { if (!open) setExpanded(null) }}>
    <Menu.Trigger asChild>
      {trigger ?? <button type="button" aria-label={t("accountMenu.label")} className="ib-head ib-head-btn ib-head-avatar">
        <span aria-hidden="true">{picture
          // eslint-disable-next-line @next/next/no-img-element -- static export, unoptimized images
          ? <img src={picture} alt="" referrerPolicy="no-referrer" />
          : initials}</span>
      </button>}
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content align={align} side={side} sideOffset={4} collisionPadding={16} onCloseAutoFocus={closeFocus} className="ib-head ib-head-menu">
        {name && <Menu.Label className="ib-head-menu__identity">
          <b data-overflow-tip={name}>{name}</b>
          {detail && <span data-overflow-tip={detail}>{detail}</span>}
          {phoneNote && <span className="ib-head-menu__note">{phoneNote}</span>}
        </Menu.Label>}
        {groups.map((group, index) => <Menu.Group key={index}>
          <Menu.Separator className="ib-head-menu__sep" />
          {group}
        </Menu.Group>)}
        {error && <p role="alert" className="ib-head-menu__error">{error}</p>}
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}
